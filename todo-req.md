# Todo-R: Requirements & Decision Record

> A multi-user, offline-capable todo PWA with self-built email/password auth and last-write-wins sync to Cloudflare D1. This document is the single source of truth for v1 and replaces the usual `ADR-*` and `GLOSSARY.md` split: every decision record and term is captured inline below.

---

## 1. Overview

**Todo-R** is a Progressive Web App where anyone can create an account and manage a single personal list of tasks. The frontend is a React PWA; the backend is a Cloudflare Worker (deployed via Pages Functions) backed by D1. The app is offline-first: reads and writes hit `localStorage` immediately, and a sync engine reconciles local state with D1 using last-write-wins (LWW) when connectivity is available.

### 1.1 Goals (v1)

- Public signup with email + password (self-built, prototype-grade).
- Per-user task list: add, edit, delete, complete, and un-complete tasks.
- Offline-first: the app remains fully usable with no network; a sync engine drains pending edits to D1 and pulls server changes on reconnect, LWW per task.
- Installable PWA with offline app shell, identity (name, icon, theme color).
- Light/dark theme toggle.
- Be testable: every behavior has automated coverage.

### 1.2 Non-goals (v1, deferred)

- **Email verification** and **password reset** ("forgot password") flows.
- **Rate limiting** or abuse protection on auth endpoints.
- **OAuth** / social login.
- **Role-based access** — all authenticated users are peers in v1.
- **Conflict resolution beyond LWW** (no CRDTs, no operational transforms, no per-field merge).
- **Background Sync API** (sync runs in the foreground only; iOS Safari lacks support anyway).
- Multiple lists, projects, tags, categories.
- Due dates, priorities, recurring tasks, reminders, subtasks.
- Drag-and-drop reordering.
- Push notifications.
- Analytics.
- Internationalization; UI copy is English-only and hard-coded.

These are tracked in §11 *Future Work*, not in scope today.

---

## 2. Glossary

| Term              | Definition                                                                                  |
|-------------------|---------------------------------------------------------------------------------------------|
| **Task**          | A single todo item. Identified by `id` (a `crypto.randomUUID()` string), scoped per user.   |
| **text**          | The user-visible task label. Non-empty, max 500 chars.                                      |
| **completed**     | Boolean; `true` once the user ticks the checkbox.                                           |
| **createdAt**     | ISO-8601 timestamp set on insert. Never mutated.                                            |
| **updatedAt**     | ISO-8601 timestamp set on every mutation. The **last-write-wins arbiter** during sync.      |
| **User**          | A registered account: `{ id, email, password_hash, created_at }`.                           |
| **Session**       | A server-side row in `sessions`; its `id` is the value of the `todo_session` cookie.        |
| **Outbox**        | The append-compacted queue of pending local edits, persisted in `localStorage` until pushed.|
| **SyncEngine**    | The module that drains the outbox to D1 and pulls server state into `localStorage` (LWW).   |
| **LWW**           | Last-write-wins: on conflict, the row with the greater `updatedAt`/`updated_at` prevails.   |
| **App shell**     | The HTML, CSS, JS, and static assets cached by the service worker for offline launch.       |
| **Manifest**      | The `manifest.webmanifest` file describing install identity (name, icons, theme color).     |
| **SW**            | Service Worker. Registered only in production builds via `vite-plugin-pwa`.                 |
| **D1**            | Cloudflare D1 serverless SQL database; the source of truth for users, sessions, and tasks.  |
| **Worker**        | Cloudflare Workers runtime hosting the API (auth + task/sync handlers) via Pages Functions. |

---

## 3. Stack & Decisions (ADR-style)

Each subsection below is a decision record. Format: *Context → Decision → Consequences*.

### 3.1 ADR-001: React + Vite + TypeScript

- **Context**: Need a familiar component model, fast HMR, and type-checked correctness.
- **Decision**: Use React 18 + Vite 5+ + TypeScript 5+.
- **Consequences**: Familiar DX; slight bundle weight. Adds `vite-plugin-pwa`, `@vitejs/plugin-react`, and a `tsconfig.json`.

### 3.2 ADR-002: localStorage only  `[SUPERSEDED by ADR-017]`

- **Context**: Small dataset, single user, no backend. Browser quota is the only constraint.
- **Decision** *(superseded)*: Persist the entire task array under a single localStorage key. No IndexedDB.
- **Consequences** *(historical)*: Synchronous API, trivial to reason about. ~5 MB cap was more than enough. Superseded once v1 adopted cloud sync (ADR-017); `localStorage` is now the *offline tier*, not the only store.

### 3.3 ADR-003: crypto.randomUUID() for IDs

- **Context**: Need stable, unique, collision-free IDs.
- **Decision**: Use the built-in `crypto.randomUUID()`. No external dep.
- **Consequences**: Zero dependency surface; requires a modern browser (already required for the SW). IDs are client-generated, so offline creates get a stable ID before sync. Tasks are unique per `(user_id, id)` in D1, not globally.

### 3.4 ADR-004: Tailwind CSS v4 for styling

- **Context**: Need utility-first CSS with no global cascade accidents.
- **Decision**: Tailwind v4 (uses the new CSS-first config, no `tailwind.config.js` required).
- **Consequences**: Fast iteration, consistent spacing/colors. Theme toggle implemented by toggling a `dark` class on `<html>`.

### 3.5 ADR-005: useState in App + props down  `[AMENDED]`

- **Context**: Single list per user, small app. Lifting state is enough.
- **Decision** *(amended)*: State now lives in two hooks — `useTasks` (wraps the local store + SyncEngine) and `useAuth` (session state). `App.tsx` consumes both and passes values/handlers down via props. Still **no Context, no useReducer, no external state lib**.
- **Consequences**: Architecture stays simple; the only lift is from `App` into two purpose-built hooks. If future versions add multiple lists or filters, lift to Context or Zustand.

### 3.6 ADR-006: Inline edit UX

- **Context**: User needs to fix typos without leaving the list.
- **Decision**: Click on a task's text to swap `<span>` for `<input>`. Save on `Enter` or blur, cancel on `Escape`. On save, the value is trimmed. If the trimmed value is empty, cancel and revert to the prior text. If the trimmed value equals the prior text, treat it as a no-op (no state mutation, no re-render).
- **Consequences**: One component handles both states, no modal, no extra routes.

### 3.7 ADR-007: Both light + dark themes with manual toggle

- **Context**: The user prefers flexibility.
- **Decision**: Default to `system` via `prefers-color-scheme`; render a toggle in the header. Persist `theme` (`"light" | "dark" | "system"`) in `localStorage` under a separate key.
- **Consequences**: Tailwind `dark:` variants enabled by a `dark` class on `<html>` driven by a small effect. Because Tailwind v4 defaults to the `media` strategy, `styles.css` must declare `@custom-variant dark (&:where(.dark, .dark *));` so the class-based toggle works as intended.

### 3.8 ADR-008: Incomplete-first sort, persisted order within group

- **Context**: Completed items are noise; users want to see pending work first.
- **Decision**: Render order = `incomplete (insertion order) -> completed (insertion order)`. Sorting is computed at render time, no stored order field. Un-completing a task re-inserts it at its original `createdAt` position within the incomplete group (it does not stay at the bottom of the list).
- **Consequences**: No drag handles, no reordering persistence. Simpler data model.

### 3.9 ADR-009: Native `confirm()` for deletes

- **Context**: Avoid fat-finger loss without writing UI for it.
- **Decision**: Use `window.confirm()` before deletion.
- **Consequences**: One-line UX. Acceptable for v1; an undo toast is a §11 candidate.

### 3.10 ADR-010: PWA installable + offline app shell  `[AMENDED]`

- **Context**: User wants offline after first load, but no push or background sync.
- **Decision** *(amended)*: `vite-plugin-pwa` with `registerType: 'autoUpdate'`, `workbox.runtimeCaching` **for the app shell only** (static assets), `manifest: true`. The SW caches static assets for offline launch; **task data is offline-capable via the `localStorage` tier + SyncEngine (ADR-017), not via Workbox**. No web-push wiring.
- **Consequences**: First visit requires network; subsequent visits work offline because both the shell and task data are available locally. Updates prompt silently.

### 3.11 ADR-011: Vitest + React Testing Library + PWA validation

- **Context**: Need unit, component, persistence, sync, and auth coverage plus a manifest sanity check.
- **Decision**: Vitest as runner, `@testing-library/react` for components, `@testing-library/user-event` for interactions, a hand-rolled `localStorage` mock helper (no extra dep), a fetch-mock helper for the API, and a manifest-validation step implemented as a schema check inside a Vitest test (no external PWA-validator package — the field set is small enough that an inline assertion is clearer).
- **Consequences**: One test command exercises all layers.

### 3.12 ADR-012: Slate + indigo palette

- **Context**: Need a calm, neutral default with one accent.
- **Decision**: Tailwind `slate-*` for neutrals, `indigo-*` for accent (buttons, focus rings, completed-checked color). Light mode primary = indigo-600; dark mode primary = indigo-400. Manifest `theme_color` = indigo-600; `background_color` = `#f8fafc` (slate-50).
- **Consequences**: Visual identity stays consistent across auth screens and the todo UI.

### 3.13 ADR-013: Cloudflare Pages for deployment  `[SUPERSEDED by ADR-018]`

- **Context**: Aligns with the parent project's Cloudflare posture (per `AGENTS.md`).
- **Decision** *(superseded)*: Target Cloudflare Pages (static). Add a `wrangler pages deploy ./dist` path; build via `npm run build`.
- **Consequences** *(historical)*: No Cloudflare Workers needed at the time. Superseded once v1 adopted auth + sync (ADR-018); deployment is now Pages Functions + D1, because a backend is required.

### 3.14 ADR-014: "Clear completed" with the same `confirm()` pattern

- **Context**: §6 exposes a footer "Clear completed" action. It is destructive, affects multiple tasks at once, and is reversible only by re-adding them.
- **Decision**: Reuse the native `confirm()` pattern from ADR-009 (`"Clear all completed tasks?"`). The action is gated: the button is rendered only when at least one task has `completed: true`. The clear is a single state update (not a loop) so persistence happens once and re-render is one pass.
- **Consequences**: Same UX trade-off as delete (acceptable for v1; an undo toast is a §11 candidate). The visibility gate prevents the button from being a no-op affordance. Adds one acceptance criterion (§4.9) and one test in §9.

### 3.15 ADR-015: Self-built email/password auth in Workers (prototype-grade)

- **Context**: Public signup is required, but v1 is explicitly a prototype, so production hardening is deferred.
- **Decision**: Implement email + password auth directly in the Worker + D1.
  - **Hashing**: PBKDF2-SHA-256 via `crypto.subtle.deriveBits`, 100k iterations, 16-byte random salt per user. Stored as `pbkdf2$100000$<base64-salt>$<base64-hash>`. Avoids bcrypt/argon2 CPU limits in Workers.
  - **Sessions**: server-side `sessions` table; the session `id` is a `crypto.randomUUID()` set as an `HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=2592000` cookie (`todo_session`). 30-day sliding renewal on activity.
  - **Password rules**: minimum 8 characters; no complexity requirements.
  - **Email validation**: regex `/^[^\s@]+@[^\s@]+$/` only; no MX check.
  - **Constant-time compare**: a manual XOR loop over `Uint8Array` bytes (Web Crypto has no constant-time compare).
- **Consequences**: Familiar UX, no third-party auth dependency. Explicit non-goals (§1.2): no email verification, no password reset, no rate limiting. If the prototype graduates, the cheapest production upgrade path is a managed provider (Clerk/WorkOS) rather than hardening this code.

### 3.16 ADR-016: Last-write-wins sync

- **Context**: Offline-first means the same task may be edited on two devices; a merge rule is required.
- **Decision**: LWW at the whole-task level. Every task carries `updatedAt` (client) / `updated_at` (server), set on every mutation. On sync, the newer version wins. Server enforcement is via SQL `WHERE` clauses on `updated_at`:
  - Upsert: `... ON CONFLICT(id) DO UPDATE SET ... WHERE excluded.updated_at >= tasks.updated_at`.
  - Delete: `DELETE FROM tasks WHERE id = ? AND user_id = ? AND updated_at <= ?`.
  Older ops silently no-op; no error is returned, only an ack. The client maintains an `outbox` of pending ops (upserts compacted to the latest version, deletes superseding prior upserts), drained by the SyncEngine on boot, after mutations (debounced 1.5s), on the browser `online` event, and via a manual "Sync now" button.
- **Consequences**: Simplest correct-ish strategy; ~1 day of sync code. Occasional silent data loss on true simultaneous edits to the same task is accepted (the app is single-user-per-list and rarely edited on two devices at once). `navigator.onLine` is unreliable, so a failed sync request is treated identically to offline — the outbox stays intact and retries on the next trigger, so wrong `onLine` readings never lose data, only delay sync. Per-field merge and CRDTs are §11 candidates.

### 3.17 ADR-017: Offline-first via localStorage + LWW sync to D1  *(supersedes ADR-002)*

- **Context**: With cloud sync (ADR-015/016), the app needs an offline tier so it stays usable without network.
- **Decision**: `localStorage` remains the offline store the UI reads from; D1 is the source of truth. Every local mutation writes to `localStorage` immediately (instant UI) and enqueues an outbox op; the SyncEngine (ADR-016) reconciles with D1. No IndexedDB.
- **Consequences**: Smallest delta from the original v1 architecture; LWW over an array is trivial. ~5 MB cap is irrelevant for a prototype. If scale demands it later, the versioned-key migration policy (§5) is the place to reconsider IndexedDB.

### 3.18 ADR-018: Pages Functions + D1 for deployment  *(supersedes ADR-013)*

- **Context**: Auth + sync require a backend; same-origin is critical for cookie auth without CORS.
- **Decision**: Deploy via Cloudflare **Pages Functions** — static assets and the Worker API served from one origin in a single `wrangler pages deploy`. D1 bound as `DB`.
- **Consequences**: Single deploy command, same-origin guaranteed (cookie auth works with no CORS config), simpler `wrangler.toml`. Frontend and backend share one repo — acceptable for a prototype; split later if the backend grows.

---

## 4. Feature Spec (Acceptance Criteria)

### 4.1 Add a task

- **Given** the user is authenticated and the input field is empty.
- **When** the user types text and presses Enter (or clicks Add).
- **Then** a new task appears at the bottom of the incomplete group with the entered text, `completed: false`, a fresh client-generated `id`, `createdAt = now`, `updatedAt = now`. It is written to `localStorage` immediately and enqueued in the outbox.
- The input enforces a hard cap of 500 characters; further keystrokes are ignored (no inline error, no silent truncation). The same cap applies to the inline-edit input (see §4.3).

### 4.2 Complete / un-complete

- **When** the user toggles the checkbox.
- **Then** `completed` flips and `updatedAt = now`. The item moves between groups without animation requirements in v1. The change is persisted locally and enqueued.

### 4.3 Edit a task (inline)

- **When** the user clicks a task's text.
- **Then** it becomes a focused `<input>` containing the current text. The input enforces the same 500-character cap as the add input.
- **Enter** or blur commits the trimmed value and sets `updatedAt = now`. If the trimmed value is empty, the edit is cancelled and the task text reverts to its prior value. If the trimmed value equals the prior value, the task is not modified (no-op; no state write, no re-render).
- **Escape** cancels and reverts to the prior value.

### 4.4 Delete a task

- **When** the user clicks the trash button.
- **Then** `confirm("Delete this task?")` is shown. On accept, the task is removed from `localStorage` and a `delete` op (with `updatedAt = now`) is enqueued. On cancel, no change.

### 4.5 Persistence + sync

- On every state change, the tasks array is serialized to `localStorage` under `todo-r:v1:tasks`, and the corresponding op is appended to the outbox under `todo-r:v1:outbox`.
- The SyncEngine (ADR-016/017) drains the outbox to D1 and pulls server changes, LWW per task. Sync triggers: on boot (after `/auth/me`), after mutations (debounced 1.5s), on the browser `online` event, and via a manual "Sync now" button.
- On app boot, the local array is read, validated, and loaded (corruption policy in §5); if authenticated and online, a `sync()` runs immediately.
- **Corruption policy** (mirrored in §5):
  - `JSON.parse` failure or non-array payload: treat as an empty list, `console.warn` once, do not overwrite the stored value.
  - Per-item validation failure (missing or wrong-typed `id` / `text` / `completed` / `createdAt` / `updatedAt`): drop the offending item(s), `console.warn` per drop, keep the rest.

### 4.6 Theme toggle

- Header contains a toggle button. The button renders a three-state icon (sun / moon / monitor) reflecting the current selection and exposes an `aria-label` of the form `"Theme: light (click to switch to dark)"`.
- Click cycles `system -> light -> dark -> system`. The choice persists in `localStorage` under `todo-r:v1:theme`.
- The `<html>` element receives or loses the `dark` class per the resolved theme. When the choice is `system`, the resolved theme re-evaluates on `prefers-color-scheme` changes via a `matchMedia` listener installed on boot and torn down on unmount.

### 4.7 Install prompt

- Manifest + 192/512 + maskable PNGs are present.
- App passes the basic installability criteria (HTTPS or localhost, valid manifest, registered SW).
- The browser's install affordance appears; no custom in-app install button in v1.
- iOS Safari does not fire `beforeinstallprompt`; the install path is Share → Add to Home Screen. This is acceptable for v1 and called out for awareness.

### 4.8 Offline

- After the first online load, reloading with the network disconnected renders the app, lists persisted tasks, and accepts adds/edits/deletes. All edits are buffered in the outbox; on reconnect, sync drains them to D1 and pulls server changes.

### 4.9 Clear completed

- The footer renders a "Clear completed" control only when at least one task has `completed: true`. When zero tasks are completed, the control is not in the DOM (not just hidden).
- **When** the user clicks "Clear completed".
- **Then** `confirm("Clear all completed tasks?")` is shown. On accept, all tasks with `completed: true` are removed in a single local state update, a `delete` op per removed task (each with `updatedAt = now`) is enqueued, and the outbox persists once. On cancel, no change.
- After a successful clear, the total count updates, the divider disappears, and the "Clear completed" control unmounts.

### 4.10 Authentication

- **Signup**: `POST /auth/signup { email, password }` with `password.length >= 8` and a plausible email. On success → `201 { user: { id, email } }` + `Set-Cookie: todo_session`. On duplicate email → `409 { error: "email_taken" }`. On validation failure → `400 { error: "invalid_input" }`.
- **Login**: `POST /auth/login { email, password }`. On success → `200 { user }` + `Set-Cookie`. On wrong email or password → `401 { error: "invalid_credentials" }` (identical message either way; no leakage).
- **Logout**: `POST /auth/logout` → `204` + clears the `todo_session` cookie. On the client, local user/session state, `todo-r:v1:tasks`, and `todo-r:v1:outbox` are cleared.
- **Session check**: `GET /auth/me` → `200 { user }` when the cookie maps to a valid, unexpired session; `401` otherwise. Called on every boot to determine initial screen.
- All `/tasks/*` and `/auth/me` routes pass through auth middleware that resolves `userId` from the cookie; unauthenticated → `401`.

### 4.11 Sync (offline-first)

- The footer shows a connectivity/sync status indicator with four states: `● Online` (green), `● Offline` (gray), `● Syncing…` (amber, while a sync is in flight), `● N pending` (amber, outbox non-empty but offline).
- A "Sync now" button appears in the header (next to the theme toggle) only when `outbox.length > 0`.
- **Push**: `POST /tasks/sync { pushes, pullSince }` sends the outbox. The server applies each op with LWW and acks applied ops; the client removes acked ops from the outbox.
- **Pull**: the same `/tasks/sync` response carries `serverState` (tasks with `updated_at > pullSince`) and `deletedIds` (tasks deleted server-side since `pullSince`). The client merges with LWW into `localStorage`: for `serverState`, overwrite the local row unless a pending outbox op for that task is newer; for `deletedIds`, remove the local row **unless** it still has a pending outbox op (an offline edit not yet pushed wins over the server-side delete).
- **Bootstrap**: after login, the client does a full pull (no `pullSince`) to seed `localStorage` from D1.
- **Failure handling**: a 401 during sync triggers logout; a 5xx/timeout leaves the outbox intact and retries on the next trigger (debounce / `online` / manual). Partial application removes only acked ops from the outbox.

---

## 5. Data Model

### 5.1 Frontend Task

```ts
type Task = {
  id: string;          // crypto.randomUUID(), client-generated
  text: string;        // 1..500 chars, trimmed
  completed: boolean;
  createdAt: string;   // ISO 8601, set on insert, never mutated
  updatedAt: string;   // ISO 8601, LWW arbiter, set on every mutation
};
```

### 5.2 D1 Schema

```sql
-- users: email/password auth (prototype-grade; ADR-015)
CREATE TABLE users (
  id            TEXT PRIMARY KEY,          -- crypto.randomUUID()
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,             -- "pbkdf2$100000$<base64-salt>$<base64-hash>"
  created_at    TEXT NOT NULL              -- ISO 8601
);

-- sessions: server-side session cookies (revocable, HttpOnly)
CREATE TABLE sessions (
  id         TEXT PRIMARY KEY,             -- crypto.randomUUID(), the cookie value
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

-- tasks: per-user, LWW by updated_at (ADR-016)
CREATE TABLE tasks (
  id          TEXT NOT NULL,               -- client-generated crypto.randomUUID()
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text        TEXT NOT NULL,
  completed   INTEGER NOT NULL DEFAULT 0,  -- 0/1 (SQLite has no BOOL)
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,               -- LWW arbiter; set on every write
  PRIMARY KEY (user_id, id)                -- task IDs unique per user, not globally
);

CREATE INDEX idx_tasks_user_updated ON tasks(user_id, updated_at);
CREATE INDEX idx_sessions_user ON sessions(user_id);
```

### 5.3 Outbox entry (frontend only)

```ts
type OutboxOp =
  | { kind: 'upsert'; task: Task }
  | { kind: 'delete'; taskId: string; updatedAt: string };
```

### 5.4 Storage keys (versioned for future migration)

- `todo-r:v1:tasks`   → `Task[]` (offline store; richer shape than pre-sync v1)
- `todo-r:v1:theme`   → `"light" | "dark" | "system"` (default `"system"`)
- `todo-r:v1:session` → `{ userId, email }` (display cache; the cookie is the real auth)
- `todo-r:v1:outbox`  → `OutboxOp[]` (sync queue; append-compacted)

A schema validator runs on load: any task missing `id` / `text` / `completed` / `createdAt` / `updatedAt`, or with wrong types, is dropped and logged.

**Schema migration policy.** Storage keys are versioned (`todo-r:v1:*`) so a future `v2` can run a one-shot migration on first read. For v1:

- On read, the loader accepts the array only when the key matches `todo-r:v1:tasks`; any other key is ignored and `console.warn`-ed (not deleted, in case a downgrade ever happens).
- Within an accepted array, per-item validation drops malformed items and keeps the rest.
- The loader never mutates stored data. Migrations, when needed, run in code on the in-memory copy and are then saved back, either under the same key (compatible shape) or a new `v2` key (breaking shape).

---

## 6. UI Layout

```
+--------------------------------------------------+
| Todo-R              [sync●] [theme toggle] [≡]   |  <-- header (sticky); [sync●] shown when outbox non-empty
+--------------------------------------------------+
| [ type here and press Enter ]                    |  <-- input
+--------------------------------------------------+
| ( ) Buy milk                          [edit][x] |
| ( ) Walk the dog                       [edit][x] |
| ---                                              |  <-- divider when completed exists
| [x] Pay electricity bill             [edit][x] |
+--------------------------------------------------+
| 3 tasks, 1 done · ● Online      [Clear completed]|  <-- footer: counts + sync status + clear
+--------------------------------------------------+
```

- One pane, mobile-first.
- Header: app name, sync indicator (when outbox non-empty), theme toggle, logout (`[≡]` or a menu). The total count lives in the footer, not the header; the input below the header is the add affordance (no separate header add button).
- Footer: total count (`"N tasks, M done"` with English pluralization — `"1 task"` / `"0 tasks"`), a sync status indicator, and a "Clear completed" control (visible only when `M > 0`, gated by `confirm()` per §4.9).
- Empty state: when there are zero tasks, the input still renders at the top. Below it, a single muted line reads `"No tasks yet — type above and press Enter."`. The footer still renders with the zero counts; the "Clear completed" control is not in the DOM.
- Auth screens (`Login`, `Signup`) render in place of the todo UI when unauthenticated — minimal forms (email + password, submit button, link to switch between login/signup). Same indigo/slate identity as the main app.

---

## 7. PWA Spec

### 7.1 Manifest

- `name`: "Todo-R"
- `short_name`: "Todo-R"
- `start_url`: "/"
- `display`: `"standalone"`
- `background_color`: `"#f8fafc"`
- `theme_color`: `"#4f46e5"` (indigo-600)
- `icons`: `192x192`, `512x512`, and a `maskable` 512x512 PNG.

### 7.2 Service Worker (via vite-plugin-pwa)

- Precache: built JS, CSS, HTML, manifest, and icons.
- Runtime caching: cache-first for same-origin **static assets only** (ADR-010, amended). Task data is **not** runtime-cached — it lives in `localStorage` and syncs via the SyncEngine.
- Network-first for navigations and the SW script itself (so updates are picked up promptly).
- `registerType`: `"autoUpdate"`, `injectRegister`: `"auto"`.

### 7.3 Icons (ADR §3.10)

- Source: a single source SVG (`scripts/icon-source.svg`) depicting an indigo "✓" inside a rounded slate square, plus a maskable variant with the Web App Icon safe-zone padding. A `prebuild` script (`scripts/render-icons.mjs`, run via `node scripts/render-icons.mjs`) uses `sharp` to render the SVGs to `public/icons/icon-192.png`, `public/icons/icon-512.png`, and `public/icons/icon-maskable-512.png`. The script is idempotent and wired as the `prebuild` step of `npm run build`.
- Swap path: drop replacement PNGs into `public/icons/` with the same filenames (and re-run `node scripts/render-icons.mjs` to regenerate from a new SVG); no code changes required.

---

## 8. Project Layout (planned)

```
todo-r/
  todo-req.md            # this file
  index.html
  package.json
  tsconfig.json
  vite.config.ts
  vitest.config.ts       # or merged into vite.config
  wrangler.toml          # Pages Functions + D1 binding
  migrations/
    0001_init.sql        # users, sessions, tasks (§5.2)
  public/
    icons/
      icon-192.png
      icon-512.png
      icon-maskable-512.png
  functions/             # Pages Functions = the Worker API (ADR-018)
    auth/
      signup.ts
      login.ts
      logout.ts
      me.ts
    tasks/
      sync.ts            # POST /tasks/sync (push+pull, LWW)
    _middleware.ts       # auth middleware: resolves userId from cookie
    _lib/
      db.ts              # D1 query helpers
      auth.ts            # hashing, session, cookie, constant-time compare
      validation.ts      # email/password/task input checks
  scripts/
    icon-source.svg
    icon-maskable-source.svg
    render-icons.mjs     # SVG -> PNG via sharp; prebuild hook
  src/
    main.tsx
    App.tsx
    components/
      Header.tsx
      TaskInput.tsx
      TaskRow.tsx
      Footer.tsx
      Login.tsx          # auth screen
      Signup.tsx         # auth screen
    hooks/
      useTheme.ts
      useAuth.ts         # session state + signup/login/logout
      useTasks.ts        # local store + SyncEngine
      useOnlineStatus.ts # navigator.onLine + online/offline events
    lib/
      storage.ts         # loadTasks/saveTasks with versioned keys + validation
      taskShape.ts       # Task type + validator
      uuid.ts            # crypto.randomUUID wrapper (for testability)
      auth.ts            # client-side auth API calls
      sync.ts            # SyncEngine: outbox drain + pull + LWW merge
    styles.css           # Tailwind v4 entrypoint, declares @custom-variant dark
    test/
      storage.test.ts
      taskShape.test.ts
      App.test.tsx
      sync.test.ts       # outbox compaction, push/pull ordering, LWW, retries
      auth.test.ts       # signup/login/logout, constant-time compare, sessions
      pwa.test.ts        # manifest + icon presence
```

`package.json` scripts (minimum set): `dev` (`vite`), `dev:api` (`wrangler pages dev dist --d1 DB=todo-r-db --proxy 5173`), `build` (`npm run render-icons && vite build`, with `render-icons` registered as a `prebuild` hook so it runs automatically), `preview` (`vite preview`), `test` (`vitest run`), `test:watch` (`vitest`), `typecheck` (`tsc --noEmit`), `lint` (project-lint convention), `render-icons` (`node scripts/render-icons.mjs`), `deploy` (`npm run build && wrangler pages deploy dist --project-name todo-r`), `db:migrate:local` (`wrangler d1 migrations apply todo-r-db --local`), `db:migrate:remote` (`wrangler d1 migrations apply todo-r-db --remote`).

---

## 9. Testing Plan

Run `npm run test` to execute:

- `taskShape.test.ts` — validators reject malformed records (including missing/wrong-typed `updatedAt`).
- `storage.test.ts` — round-trip across reloads using a mocked `localStorage`; corruption fallback returns `[]` on `JSON.parse` failure and drops malformed items on per-item validation failure; the `todo-r:v1:tasks`, `todo-r:v1:theme`, `todo-r:v1:session`, and `todo-r:v1:outbox` keys round-trip independently.
- `App.test.tsx` — adds, completes, un-completes (re-inserts at original `createdAt` position), edits (Enter/Esc/blur, empty-cancel, unchanged-noop, 500-char cap), deletes (with `confirm` stubbed), clear-completed (visibility gated on `M > 0`, with `confirm` stubbed, single persistence write), theme toggle cycles and persists across simulated reload, empty state renders the hint copy, sort order is incomplete-first.
- `sync.test.ts` — outbox compaction (newer upsert replaces older upsert for the same task; delete supersedes prior upsert), push-then-pull ordering, LWW at the server (older ops no-op via `WHERE updated_at`), pull-merge preserves local tasks whose pending outbox op is newer, reconnect retries on next trigger after a failed sync, 401 during sync triggers logout.
- `auth.test.ts` — signup (success, duplicate email → 409, validation failure → 400), login (success, wrong email/password → identical 401), logout clears cookie + client state, `/auth/me` returns user for valid session and 401 otherwise, constant-time compare path is exercised, password hashing round-trips via `crypto.subtle`.
- `pwa.test.ts` — manifest file exists with required keys; required icons exist and are non-empty PNGs of the declared dimensions.

Coverage target: ≥ 90% of `src/lib/**`, `src/App.tsx`, and `functions/**` (informal, not enforced).

---

## 10. Deployment

- **One-time setup**: `wrangler login`; `wrangler d1 create todo-r-db` (copy the ID into `wrangler.toml`); `wrangler pages project create todo-r`; `npm run db:migrate:remote` to apply `migrations/0001_init.sql` to the remote D1.
- Build: `npm run build` produces `dist/` (the `prebuild` step regenerates icons from SVG first).
- Preview locally: `npm run dev:api` (serves `dist/` + the Pages Functions + local D1, proxying to Vite). For pure frontend HMR without the API, `npm run dev`.
- Deploy: `npm run deploy` (builds, then `wrangler pages deploy dist --project-name todo-r`). Apply migrations with `npm run db:migrate:remote` when the schema changes.
- Secrets: none required in v1 (session IDs are random UUIDs in D1; no signing key). If future secrets are needed, use `wrangler pages secret put`.
- No server-side env vars beyond the D1 binding.

---

## 11. Future Work (deferred, listed for awareness only)

- Email verification + password reset ("forgot password") flows.
- Rate limiting on auth endpoints (Cloudflare built-in, or a D1-backed counter).
- OAuth / social login.
- Per-field merge replacing whole-task LWW (when LWW data loss becomes a real complaint).
- CRDTs or operational transforms for true concurrent editing.
- Multi-list support with routing.
- Due dates, priorities, tags, search.
- Subtasks and recurring tasks.
- Drag-to-reorder with persisted order index.
- Undo-toast for deletes and clears.
- Background Sync API for tab-closed sync.
- Push reminders.
- A11y audit and keyboard-only flow rehearsal.

---

## 12. Open Questions

- (none for v1; all rescope questions were resolved during the brainstorming session on 2026-07-06. Decisions: public signup, self-built email/password auth (ADR-015), offline-first with LWW sync (ADR-016/017), Pages Functions + D1 deployment (ADR-018).)
