# PROJECT-REVIEW.md — Todo-R (todo-git-d) v1.0.0

**Review date:** 2026-07-09
**Reviewer:** Mavis (mavis orchestrator) — synthesized from four parallel specialist reviews
**Scope:** Read-only audit of the shipped v1.0.0 codebase. No project files were modified by any review track.
**Source of truth:** the code itself; `todo-req.md`, `STATUS.md`, and `CHANGELOG.md` used as context only.

> **Upstream reviews** (all in `/.mavis/reviews/`):
> - `code-architecture.md` — coder, 21 findings (1 C, 3 H, 6 M, 6 L, 5 N)
> - `security-auth.md` — coder, 20 findings (2 C, 4 H, 6 M, 8 L) + 17 attack scenarios + 8 spec-deferred items
> - `requirements-tests.md` — general, 2 H + 7 M + 7 L + full coverage matrix (11 reqs, 18 ADRs) + test adequacy
> - `deployment-ops.md` — general, 3 H + 6 M + 9 L + 12-step pre-deploy checklist

---

## 1. Executive Summary

**Verdict: Do not ship as v1.0.0 in current state.** The headline feature — cross-device sync to D1 — does not work at all because of a single bind-order bug (`db.ts:80`), and the second-most-promised behavior — 30-day sliding session renewal — is spec drift. `STATUS.md`'s claim of "all gates green / 82/82 tests" is structurally misleading: the test suite exercises pure helpers and the client, while the entire server DB layer (`functions/_lib/db.ts`), the auth middleware, and `runSync` against a real D1 have **zero execution coverage**. A dependency-free smoke harness that re-implements invariants cannot catch this class of bug by design.

**Must-fix before any production deploy (in order):**
1. **C1** — Swap `userId`/`t.id` in the `upsertTask` bind at `functions/_lib/db.ts:80`. (Independently corroborated by code-architecture and security-auth.)
2. **C2** — Either implement sliding session renewal in middleware (per ADR-015) or amend ADR-015 to "fixed 30-day TTL". Sessions currently hard-expire 30 days after issue regardless of activity.
3. **H-class (sync lifecycle)** — Add a tombstone table so deletes propagate; trigger a full pull on login; fully reset in-memory tasks + `pullSince` on logout (the last is a cross-account data-exposure bug, not just UX).
4. **Add a real-D1 integration test** so the C1 class of bug cannot return. A ~30 LOC `globalSetup` that boots Miniflare + applies `migrations/0001_init.sql` would have caught C1, H-sync, and the sliding-renewal gap in a single pass.

**Spec coverage (per requirements-tests audit):** §4 acceptance criteria: 64% COVERED, 36% PARTIAL, 0% MISSING. ADR compliance: 78% FOLLOWED, 11% PARTIAL, 0% DIVERGED (2/18 N/A superseded). The "partials" are coverage / wiring gaps, not feature gaps.

**Auth primitives are honest.** PBKDF2-SHA-256 100k via Web Crypto, 16-byte per-user salt, manual constant-time compare, dummy-PBKDF2 user-enumeration mitigation, identical 401 on bad email/password, no SQL string concatenation, no `dangerouslySetInnerHTML`, no `eval`/`new Function`, no SW cache of API responses. Cookies are `HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=2592000`.

**Recommended path:**
- **Option A (ship-after-fixes):** Fix C1, C2, and the H-sync triad; add the Miniflare integration test. Then publish v1.0.0. Estimated 1–2 days of work for a single engineer.
- **Option B (downgrade + ship):** If you want to deploy *now*, revert `package.json` to `0.9.0`, change `CHANGELOG.md` to "v0.9.0 prototype — single-device only, sync is documented as broken in this build", fix C1, and ship with that scope.

---

## 2. Scope and Methodology

**What was reviewed** (read-only, no project files modified):
- `src/**` — all components, hooks, lib, App.tsx, main.tsx, styles, version
- `functions/**` — `_lib/*`, `_middleware.ts`, `auth/*`, `tasks/sync.ts`
- `migrations/0001_init.sql`, `wrangler.toml`, `vite.config.ts`, `tsconfig.json`, `eslint.config.js`, `package.json`
- `scripts/render-icons.mjs`, `scripts/test-worker.mjs`
- `.github/workflows/ci.yml`
- `todo-req.md`, `STATUS.md`, `CHANGELOG.md`, `README.md`

**What was NOT reviewed:** Cloudflare account state, `dist/` build output, browser runtime behavior (RTL tests cover the major flows; the offline lifecycle is the main uncovered behavior).

**Methodology:**
- Four parallel specialist tracks (code, security, requirements/tests, deployment) each producing an evidence-anchored report with file:line citations and severity-graded findings.
- Each track was independently re-verified by a `verifier` agent that opened the cited code paths itself and tried to refute or confirm each finding.
- The smoke harness (`scripts/test-worker.mjs`) was re-run by the deployment-ops track: 9/9 pass.
- This synthesis cross-references findings across tracks, deduplicates, and reconciles contradictions (e.g. security-auth's "no rate limiting" + requirements-tests' "spec-deferred risk" → one finding, not two).

**Verification verdict per upstream review:**
- ✅ deployment-ops: PASS (verifier re-derived, found 2 minor producer typos that don't change verdict)
- ✅ code-architecture: PASS (verifier confirmed 17/21 findings, including C1)
- ✅ requirements-tests: PASS
- ✅ security-auth: PASS
- ❌ final synthesis (originally assigned to `general`): killed by 23-min timeout before producing any output. The synthesis was therefore produced directly by the orchestrator from the four verified upstream reports.

---

## 3. Findings (consolidated, deduplicated)

**ID scheme:** `F-CODE-NNN`, `F-SEC-NNN`, `F-REQ-NNN`, `F-OPS-NNN` — keyed to the source track; cross-references noted inline.

### 🔴 Critical

#### F-CODE-C1 / F-SEC-C1 — `upsertTask` binds `id`/`user_id` in swapped order; sync persistence is fundamentally broken
- **Source:** code-architecture C1, security-auth C1 (independently corroborated)
- **Evidence:** `functions/_lib/db.ts:16-22` (SQL `INSERT INTO tasks (id, user_id, …)`) vs `functions/_lib/db.ts:78-81` (`.bind(userId, t.id, …)` — first two args swapped)
- **Impact:**
  1. Every task insert writes `id = <userId>`, `user_id = <taskId>`. The `user_id` column holds a task UUID that doesn't match any real `users.id` → D1's FK constraint `tasks.user_id REFERENCES users(id) ON DELETE CASCADE` (`migrations/0001_init.sql:23`) is violated on every insert. The first push propagates and `/tasks/sync` 500s.
  2. `pullAllTasks`/`pullTasksSince` (`db.ts:26-27`, `WHERE user_id = ?`) bind the real `userId` but the stored column is a task UUID → pulls return `[]` always.
  3. `deleteTaskLww` (`db.ts:23-24, 91`) is correctly ordered, so it never matches a row written by the swapped upsert → server deletes silently no-op.
  4. `ON CONFLICT(user_id, id)` keys on `(taskId, userId)`, breaking the documented `(user_id, id)` composite-PK contract. Coincidentally not a cross-user leak under the swap, but the contract is wrong.
- **Why tests miss it:** `src/test/auth.test.ts` imports `functions/_lib/auth.ts` / `validation.ts` / `sync.ts` only — never `db.ts`. `runSync` is tested only through its pure sub-helpers. `scripts/test-worker.mjs` re-implements invariants (intentional, see deployment-ops appendix), so it can't catch the bug.
- **Fix (1 line):** `.bind(t.id, userId, t.text, t.completed, t.createdAt, t.updatedAt)`. Then add a real-D1 round-trip integration test (see F-REQ-M6).
- **Why Critical:** the headline feature (cross-device sync) does not work at all in the shipped build.

#### F-CODE-M1 / F-SEC-C2 / F-REQ-H2 / F-OPS-M3 — ADR-015 "30-day sliding renewal" is unimplemented
- **Source:** code-architecture M1, security-auth C2, requirements-tests H2, deployment-ops M3 (all converge)
- **Evidence:** `functions/_lib/auth.ts:138-147` `resolveSession` returns `renewedAt` but `grep -r 'renewedAt' functions src` shows zero callers. No handler updates `sessions.expires_at`; no route re-emits `Set-Cookie` on each request.
- **Impact:** Sessions hard-expire 30 days after creation regardless of activity. Power users get logged out on day 31 even if they used the app daily. The `renewedAt` field is dead code masquerading as a feature.
- **Fix:** either (a) in `_middleware.ts`, when within `SESSION_TTL_SECONDS/2` of expiry, `UPDATE sessions SET expires_at = ? WHERE id = ?` and re-emit `Set-Cookie`; or (b) downgrade the spec/ADR text to "fixed 30-day TTL, no sliding".
- **Why Critical:** spec drift between the authoritative document and the running code on a documented user-visible behavior. The next contributor who reads ADR-015 and tries to use `renewedAt` will be confused.

### 🟠 High

#### F-CODE-H1 / F-OPS-H1 / F-SEC-L8 — No `.gitignore`; first `git add .` will commit ~326 MB of `node_modules` and ~804 KB of `dist`
- **Source:** deployment-ops H1, code-architecture L4 (related), security-auth L8 (cross-pointer)
- **Evidence:** `find … -name .gitignore` → empty. `du -sh node_modules dist` → 326 MB + 804 KB. Repo is currently not a git repo (`git status` → "not a git repository"); `.github/workflows/ci.yml` and the `STATUS.md` sprint tracker imply one is expected.
- **Impact:** First-time owner burns a `git add .` and pushes a 300+ MB initial commit. Also pushes `dist/*.map` source maps that reconstruct the source (including the C1 bug).
- **Fix:** add `.gitignore` with at minimum `node_modules/`, `dist/`, `public/icons/`, `.wrangler/`, `.dev.vars`, `*.log`, `.DS_Store` before any `git init`.

#### F-CODE-H2 / F-REQ (related to §4.11) — `deletedIds` is always `[]`; cross-device deletes never propagate and deleted tasks resurrect
- **Source:** code-architecture H1, security-auth (spec-deferred cross-pointer, not double-flagged)
- **Evidence:** `functions/_lib/sync.ts:122` hard-codes `deletedIds: []`. No tombstone table (the comment at `sync.ts:8-15` admits this). §4.11 Pull explicitly promises `deletedIds` = "tasks deleted server-side since `pullSince`".
- **Impact:** Device A deletes a task → server `DELETE`s the row → device B's next pull sees neither the row in `serverState` nor the id in `deletedIds` → `mergeServerState` never removes it. Worse, B's next mutation re-upserts the "deleted" task → resurrection loop.
- **Fix (v1-appropriate):** add a `tombstones(user_id, id, deleted_at)` table; on delete, insert a tombstone; in `runSync`, return tombstones with `deleted_at > pullSince` as `deletedIds`. Prune tombstones older than ~30 days.

#### F-CODE-H3 / F-REQ-H1 — No full-pull on login + logout leaves `pullSince` intact → cross-account data exposure
- **Source:** code-architecture H3, requirements-tests H1
- **Evidence:** `src/hooks/useTasks.ts:113-116` runs `syncNow()` once on mount, in a `[]`-dep effect, **before** `useAuth` resolves to `authenticated`. Nothing re-triggers a sync on the auth transition. `src/hooks/useAuth.ts:87-92` `logout()` calls `clearUserData()` (`storage.ts:140-145`, removes `tasks`/`outbox`/`session` only), but does NOT call `useTasks.reset()` (so in-memory tasks survive) and does NOT clear `pullSince`. `resetSyncState()` exists but has zero callers.
- **Impact:** (a) §4.11 "Bootstrap: after login, the client does a full pull" is not implemented. (b) On a shared browser, User B logs in and immediately sees User A's cached tasks rendered. (c) Stale `pullSince` forces an incremental pull even if a full one did run. This is a **cross-account data-exposure bug, not just a UX glitch**.
- **Fix (≤ 8 lines):** in `useAuth.logout()`, call `resetSyncState()` (or add `todo-r:v1:pullSince` to `clearUserData`); in `App.tsx`, call `tasks.reset()` on the auth transition to `unauthenticated`; in `useTasks`, gate the boot sync on `auth.status === 'authenticated'` and force a full pull on that transition.

#### F-OPS-H2 — `scripts/render-icons.mjs` silently exits 0 if `sharp` fails to import
- **Source:** deployment-ops H2
- **Evidence:** `scripts/render-icons.mjs:24-28` wraps the `sharp` import in `try/catch` and `process.exit(0)` on failure.
- **Impact:** A fresh clone on an arch where sharp's prebuilt binary is unavailable (e.g. arm64 with missing libvips) builds successfully, ships a `manifest.webmanifest` pointing at `/icons/*.png` that don't exist, and the PWA install silently fails in production. `pwa.test.ts:54-64` uses `it.skip()` on missing icons, so the test suite still passes.
- **Fix:** make the failure loud — `process.exit(1)` plus a clear message; or copy a checked-in fallback PNG set and `console.warn` (graceful degradation). Either way, the test must assert that `dist/icons/*.png` exist and are valid PNGs > 1 KB after `npm run build`, not `it.skip()` when missing.

#### F-OPS-H3 — No 5xx error handler in `functions/_lib/http.ts`; no `console.error` anywhere in `functions/`
- **Source:** deployment-ops H3, security-auth M3 (related)
- **Evidence:** `functions/_lib/http.ts` only exports `badRequest`/`unauthorized`/`conflict` + status helpers. `grep -r 'console.error\|console.log' functions/` → 0 matches. FK violations (F-CODE-C1) or any D1 driver error surface as Cloudflare's default HTML 500 page; the client (`src/lib/auth.ts:parseError`) tries to `res.json()` it, fails, falls back to `'request_failed'`.
- **Impact:** Operators have no signal in Cloudflare Workers tail when something breaks in production. Users see only "request failed" with no diagnostic. A whole class of "D1 blip → silent 500 → mystery" is invisible.
- **Fix:** add `serverError()` to `http.ts`; wrap each handler's DB calls in `try/catch`; emit `console.error({ path, userId, err })` on the catch.

#### F-SEC-M1 — No security headers (CSP, HSTS, X-Frame-Options, X-Content-Type-Options, Referrer-Policy, Permissions-Policy)
- **Source:** security-auth M1
- **Evidence:** no `_headers` file in the project; no header-setting path in any handler. Cloudflare Pages does not add response headers by default.
- **Impact:** No CSP → if a future component uses `dangerouslySetInnerHTML`, XSS blast radius is the entire origin. No HSTS → first-visit downgrade. No `X-Content-Type-Options: nosniff` → MIME-type confusion. No `X-Frame-Options` → app can be iframed (clickjacking on auth screen). No `Referrer-Policy` → outbound link path leak.
- **Fix:** add a `_headers` file at the project root with at minimum HSTS (`max-age=31536000; includeSubDomains; preload`), `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: same-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`, and a strict CSP (`default-src 'self'; img-src 'self' data:; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'`). The `'unsafe-inline'` on `style-src` is required for Tailwind v4's runtime-injected CSS; drop it once verified.

#### F-SEC-H3 — No CSRF defense beyond `SameSite=Lax`
- **Source:** security-auth H3
- **Evidence:** All state-changing endpoints are POST; middleware does not check `Origin` or `Referer`. `SameSite=Lax` is the only defense.
- **Impact:** Modern Chromium / Firefox / Safari block cross-site POST CSRF. Older browsers (Safari <12, some WebViews, some privacy extensions) downgrade Lax to None → vulnerable. If a future ADR introduces GET-with-side-effects, the first regression becomes CSRF-able silently.
- **Fix:** in `_middleware.ts`, add `if (request.method === 'POST' && request.headers.get('Origin') && new URL(request.headers.get('Origin')!).origin !== new URL(request.url).origin) return unauthorized()`. Five lines.

#### F-REQ-M6 — No integration test of the real Worker handlers with a real D1
- **Source:** requirements-tests M6
- **Evidence:** No test imports `functions/_lib/db.ts`. `runSync` is tested only through its pure sub-helpers. No Miniflare / D1 in the test suite. `scripts/test-worker.mjs` re-implements invariants (intentional, see §L3 in the report) → can't catch impl regressions in lockstep.
- **Impact:** The C1 bug, the M1 sliding-renewal gap, the M3 login-401 wiring, the §4.10 / §4.11 server-side handling are all completely uncovered. The "82/82 green" line in `STATUS.md` is structurally misleading because the most consequential server code has zero execution coverage.
- **Fix:** add a Miniflare-backed Vitest `globalSetup` (~30 LOC) that boots the Worker against an in-memory D1 with `migrations/0001_init.sql` applied. This single test would have caught F-CODE-C1, F-CODE-H1, F-CODE-H2/H3, and the M1 sliding-renewal gap in one pass. Closes M1, M2, M6 from requirements-tests together.

#### F-SEC-H1 — Hard-coded dummy PBKDF2 hash in user-enumeration mitigation is brittle
- **Source:** security-auth H1
- **Evidence:** `functions/_lib/auth.ts:196` parses the literal `'pbkdf2$100000$AAAAAAAAAAAAAAAAAAAAAAA=$' + '0'.repeat(44)`. The salt is 23 chars (one short of standard 16-byte base64), the "hash" is 44 zeros (decodes to 33 bytes, not 32). The mitigation works in practice (`atob` accepts the salt) but a future tightening of `parseStoredHash` would crash the fake path.
- **Impact:** Today: timing-equivalent on the dummy branch. Future: if `parseStoredHash` is hardened to enforce 32-byte hash length, the missing-user path throws.
- **Fix:** generate the dummy hash at boot using `hashPassword('!do-not-use-' + Date.now())` and reuse it. Assert in test that `parseStoredHash` accepts and rejects what you expect.

#### F-SEC-H2 — `constantTimeEqual` length-aware branch observable in wall-clock time
- **Source:** security-auth H2
- **Evidence:** `functions/_lib/auth.ts:71-87` loops `max(a.length, b.length)`; length mismatch doubles the loop. Sub-microsecond in practice → H, not C.
- **Impact:** Theoretical timing channel that lets an attacker correlate "long password, long email" submissions against the response time. Combined with F-SEC-H1's brittle dummy hash, the timing surface widens.
- **Fix:** loop `min(a.length, b.length)` and scan-but-discard both extra tails to a fixed bound (e.g. 1024). Or document the leak and pair with a hash-length assertion at `parseStoredHash` so all in-spec hashes are the same length.

### 🟡 Medium (consolidated; full per-track lists in upstream reports)

| ID | Finding | Source |
|----|---------|--------|
| F-CODE-M2 | Side effects (persist + nested setState) inside a `setState` updater — `useTasks.ts:136-144`; idempotent today, fragile under StrictMode. | code-architecture M2 |
| F-CODE-M3 | Outbox loaded with unchecked cast; tasks validated but ops are not — `storage.ts:86-96`. | code-architecture M3 |
| F-CODE-M4 | Pull cursor derived from client clock + strict `>` can permanently drop a slow-clock device's writes — `sync.ts:196-197` vs `db.ts:26`. | code-architecture M4 |
| F-CODE-M6 | Boot sync fires while unauthenticated → spurious 401 → `auth.logout()` network call on every cold load without a live session. | code-architecture M6 |
| F-CODE-L1 | Dead / duplicated code: `http.ts:25-26` `syncPayload`/`mePayload` unused; `types.ts:79-87` `toDTO` unused (sync.ts:114-120 inlines the same mapping). | code-architecture L1 |
| F-CODE-L2 | `'todo-r:v1:pullSince'` is a raw literal 3× in `src/lib/sync.ts`; absent from `KEYS` in `storage.ts:11-16`; absent from spec §5.4. | code-architecture L2, requirements-tests M4 |
| F-CODE-L3 | Non-null assertions in `opToWrite` (`functions/_lib/sync.ts:101-105`) hide the swap class of bug. | code-architecture L3 |
| F-CODE-L4 | Dead tsconfig include: `tsconfig.json:26` references nonexistent `vitest.config.ts`. | code-architecture L4 |
| F-CODE-L5 | Client `logout()` has no error handling — `src/lib/auth.ts:56-58`/`useAuth.ts:87-92`: if the logout `fetch` rejects, the user is stranded logged-in locally. | code-architecture L5 |
| F-SEC-M2 | `console.warn` of raw task payload during corruption fallback exposes user data to devtools / log proxies — `storage.ts:64,68,76`. Log a count, not the item. | security-auth M2 |
| F-SEC-M3 | `runSync` (and other D1-touching handlers) have no try/catch around DB calls — any D1 error surfaces as opaque 500. | security-auth M3 |
| F-SEC-M4 | Cookie parser uses `split(';')` + naive trim; robust against current emitter (UUID with no `=`) but fragile to future changes. | security-auth M4 |
| F-SEC-M5 | Caret-ranged deps (`"react": "^18.3.1"` etc.) — supply-chain risk; out of scope for v1 per §11. | security-auth M5 |
| F-SEC-M6 | Source maps ship in production (`vite.config.ts:55` `sourcemap: true`); reveals source, including F-CODE-C1. | security-auth M6 |
| F-SEC-L1 | `getUserByEmail`/`getUserById` use `SELECT *` → `password_hash` flows into every handler that calls them. Defensive: switch to `id, email, created_at`. | security-auth L1 |
| F-SEC-L2 | Email regex `/^[^\s@]+@[^\s@]+$/` accepts `a@b`, `<script>@<x>`. Spec-defensive; consider RFC 5322 "lite". | security-auth L2 |
| F-SEC-L3 | `isValidPassword` only checks `length >= 8`; accepts 8 spaces / 8 nulls / 8 control chars. Login does not re-validate. | security-auth L3 |
| F-REQ-M1 | `_middleware.ts` has zero direct test coverage. | requirements-tests M1 |
| F-REQ-M2 | Many exports in `functions/_lib/auth.ts` (`resolveSession`, `authenticate`, `readSessionCookie`, `buildSessionCookie`, `clearSessionCookie`, `issueSession`, `sessionExpiryIso`, `parseStoredHash`) are uncovered. The expired-session branch in `resolveSession` is uncovered. | requirements-tests M2 |
| F-REQ-M3 | `AppData.email` is dead. | requirements-tests M3 |
| F-REQ-M5 | `resolveSession` does not handle malformed `expires_at` (e.g. `NaN` from `Date.parse`) — silently treats as non-expired. Use `Number.isFinite`. | requirements-tests M5 |
| F-REQ-M7 | Boot-sync `useEffect` (`useTasks.ts:113-116`) is fire-and-forget — non-`SyncAuthError` rejections are unhandled. | requirements-tests M7 |
| F-OPS-M1 | CI workflow has no deploy step, but uploads `dist` as 7-day artifact no downstream job consumes — wasteful. | deployment-ops M1 |
| F-OPS-M2 | Index `idx_sessions_user ON sessions(user_id)` is unused — no `WHERE user_id = ?` against sessions. Either drop or add a `0002_drop_idx_sessions_user.sql`. | deployment-ops M2 |
| F-OPS-M4 | `sessions` table has no expiry sweep — rows live forever. Harmless for v1 personal use; flag for §11. | deployment-ops M4 |
| F-OPS-M5 | No deploy workflow / no production-environment contract — owner SSH-into-laptop every release. | deployment-ops M5 |
| F-OPS-M6 | `compatibility_date = "2024-11-01"` is ~20 months stale; one-character risk-free bump. | deployment-ops M6 |

### 🟢 Low (consolidated; ~30 entries — see upstream reports for the full lists)

Highlights worth surfacing: dead `compatibility_date` typo references in code (false alarm, file is correct); sourcemap in production (defensive); `tsconfig.json:26` includes nonexistent `vitest.config.ts` (harmless); `eslint` step in CI has `continue-on-error: true` (acknowledged in `eslint.config.js` and `STATUS.md`); the corruption-policy `console.warn` exposes the dropped task object (F-SEC-M2, listed as Medium). Nits: `Header.tsx` `themeName` is an identity map; `Footer.tsx` `STATUS_META.pending.label` is a dead placeholder; `vite.config.ts` `runtimeCaching` CacheFirst for `style`/`script` overlaps Workbox precache; `TaskInput.tsx:28` `role="search"` on an add-task form is misleading semantics.

---

## 4. Risk Summary

| Severity | Count | Highest-impact items |
|----------|------:|---------------------|
| Critical | 2 | F-CODE-C1 (db.ts bind swap), F-CODE-M1 / F-SEC-C2 (sliding renewal) |
| High | 9 | F-CODE-H1–H3 (sync lifecycle), F-OPS-H1–H3 (deploy), F-SEC-M1 + F-SEC-H3 (headers / CSRF), F-REQ-M6 (no D1 integration test), F-SEC-H1/H2 (auth timing) |
| Medium | 27 | Across all four tracks; mostly polish / coverage |
| Low | ~30 | Nits, defensive hardening, supply-chain awareness |
| **Total** | **~68** | (deduplicated) |

**By track:**
- code-architecture: 1 C, 3 H, 6 M, 6 L, 5 N = 21
- security-auth: 2 C, 4 H, 6 M, 8 L = 20 (+ 8 spec-deferred items *not* double-flagged here)
- requirements-tests: 0 C, 2 H, 7 M, 7 L = 16
- deployment-ops: 0 C, 3 H, 6 M, 9 L = 18
- **After dedup:** 2 C, 9 H, 27 M, ~30 L ≈ 68 unique findings

---

## 5. Coverage Matrix (upstream track → report section)

| Upstream review | Report section(s) | Important exclusions |
|------------------|--------------------|----------------------|
| `code-architecture.md` | §3 (F-CODE-C1, M-series) | Nits in §N listed in upstream; not all re-summarized here |
| `security-auth.md` | §3 (F-SEC-C2, H-series, M1, L-series) | "Spec-deferred risks" (8 items) **intentionally not** listed in §3 because the spec (`todo-req.md` §1.2, §11) explicitly defers them; double-flagging would distort the verdict. See security-auth §"Spec-deferred risks" |
| `requirements-tests.md` | §3 (F-REQ-H1, H2, M1–M7) | Per-suite test-adequacy verdict folded into F-REQ-M6; full per-suite table in upstream §3 |
| `deployment-ops.md` | §3 (F-OPS-H1, H2, H3, M-series) | Pre-deploy checklist (12 steps) is in the upstream report; key items folded into remediation roadmap below |

---

## 6. Remediation Roadmap

**Effort:** S = <1 hour, M = 1–4 hours, L = 1+ day.

### Block ship — must fix
1. **[M] Fix F-CODE-C1.** Swap the first two bind args in `functions/_lib/db.ts:80` to `.bind(t.id, userId, …)`. *Without this, cross-device sync silently stores/retrieves nothing.*
2. **[M] Fix F-CODE-M1 / F-SEC-C2.** Either implement sliding renewal in middleware (when within `SESSION_TTL_SECONDS/2` of expiry, UPDATE `sessions.expires_at` and re-emit `Set-Cookie`) **or** amend ADR-015/§3.15 to "fixed 30-day TTL, no sliding".
3. **[L] Fix F-CODE-H1, F-CODE-H2, F-CODE-H3 (sync lifecycle triad).** Add a `tombstones` table; trigger a full pull on login; fully reset in-memory tasks + `pullSince` on logout. These are what make "offline-first LWW sync" actually behave as the spec promises.
4. **[L] Add a real-D1 integration test (F-REQ-M6).** Miniflare + `migrations/0001_init.sql` in `globalSetup`. This single test would have caught items 1, 3, and the sliding-renewal gap in one pass.

### High-priority hardening
5. **[S] F-OPS-H1 — add `.gitignore` before `git init`.** 5-line fix, single highest-leverage pre-deploy action.
6. **[S] F-OPS-H2 — make `render-icons.mjs` fail loudly when sharp missing.** `process.exit(1)` + clear message; remove `it.skip()` in `pwa.test.ts` once icon existence is guaranteed.
7. **[S] F-OPS-H3 — add `serverError()` to `functions/_lib/http.ts` + `try/catch` in handlers + `console.error` in catch.** Five lines; restores operator visibility.
8. **[S] F-SEC-M1 — add a `_headers` file** with HSTS, nosniff, X-Frame-Options DENY, Referrer-Policy, Permissions-Policy, strict CSP (see §3 F-SEC-M1 for the exact recommended set).
9. **[S] F-SEC-H3 — add a 5-line `Origin` check in `_middleware.ts`** for POST routes.
10. **[S] F-SEC-H1 — generate the dummy PBKDF2 hash at boot**, not as a hard-coded literal.
11. **[M] F-SEC-H2 — fix `constantTimeEqual` to loop `min(a.length, b.length)`** with scan-and-discard to a fixed bound.

### Medium-priority polish
12. **[S] F-SEC-M2 — change `console.warn` in storage corruption fallback to log a count, not the item.**
13. **[S] F-CODE-L2 / F-REQ-M4 — add `pullSince` to the `KEYS` constant in `storage.ts:11-16`** and to spec §5.4.
14. **[S] F-CODE-L4 — remove the dead `vitest.config.ts` include in `tsconfig.json:26`.**
15. **[S] F-OPS-M6 — bump `compatibility_date` to a current monthly date** in `wrangler.toml`.
16. **[S] F-OPS-M2 — drop the unused `idx_sessions_user` index** (or add `0002_drop_idx_sessions_user.sql`).
17. **[S] F-CODE-M6 / F-REQ-M7 — gate the boot-sync effect on `auth.status === 'authenticated'`** and add `.catch(noop)` for non-auth rejections.
18. **[M] F-CODE-M2 — move persist + `setOutbox` out of the `setTasks` updater** in `useTasks.ts:136-144`.
19. **[M] F-CODE-M3 — add per-item validation in `loadOutbox()`** mirroring the `loadTasks()` policy.
20. **[M] F-CODE-M4 — derive the pull cursor from the server's returned `updatedAt`**, not the client's clock.
21. **[M] F-SEC-L1 — switch `getUserByEmail`/`getUserById` to `SELECT id, email, created_at`**; keep `getUserAuth` for `authenticate` only.
22. **[M] F-REQ-M1, F-REQ-M2 — add a unit test injecting a fake `D1Database` + fake request into `_middleware.ts` and `resolveSession`.**
23. **[M] F-REQ-M5 — guard `resolveSession` against malformed `expires_at`** with `Number.isFinite(...)`.

### Low / optional
- F-SEC-M5, F-SEC-M6 (deps by SHA; `sourcemap: 'hidden'`) — acknowledge as future work per §11.
- F-OPS-M5 (deploy workflow) — out of v1 scope.
- Code nits in §N (Header/Footer/vite.config.ts/TaskInput) — opportunistic.

---

## 7. Verdict

**Ship-as-is:** ❌ No. Two Critical findings (F-CODE-C1 in particular) make the headline cross-device sync feature non-functional in the shipped build.

**Ship-after-fixes:** ✅ Yes, this is the recommended path. Items 1–4 in the remediation roadmap are non-negotiable. Items 5–11 are high-leverage and small. Items 12–23 are medium-priority polish that can ship in v1.0.1. Estimated 1–2 days for a single engineer to land 1–11.

**Block (roll back to v0.x):** ⚠️ If you want to deploy *now* without doing the work, downgrade `package.json` to `0.9.0`, update `CHANGELOG.md` to "v0.9.0 prototype — single-device only; cross-device sync is documented as broken in this build", fix F-CODE-C1, and ship under the v0.x label with that scope. The remaining H-class items can then be addressed in v1.0.0.

---

## 8. Appendices

### 8.1 Evidence Inventory (files reviewed)

`src/App.tsx`, `src/main.tsx`, `src/styles.css`, `src/version.ts`, `src/components/{Header,TaskInput,TaskRow,Footer,AuthForms}.tsx`, `src/hooks/{useTheme,useOnlineStatus,useAuth,useTasks}.ts`, `src/lib/{taskShape,uuid,storage,auth,sync}.ts`, `src/test/*.{test.ts,test.tsx}`, `functions/_middleware.ts`, `functions/_lib/{db,auth,validation,sync,http,types}.ts`, `functions/auth/{signup,login,logout,me}.ts`, `functions/tasks/sync.ts`, `migrations/0001_init.sql`, `wrangler.toml`, `vite.config.ts`, `tsconfig.json`, `eslint.config.js`, `package.json`, `package-lock.json`, `scripts/render-icons.mjs`, `scripts/test-worker.mjs`, `scripts/icon-source.svg`, `scripts/icon-maskable-source.svg`, `.github/workflows/ci.yml`, `todo-req.md`, `STATUS.md`, `CHANGELOG.md`, `README.md`.

### 8.2 Per-Track TL;DR

- **code-architecture (21 findings, 1C/3H/6M/6L/5N):** Architecture is clean, TS strict honored, validation + auth crypto solid. **C1** is the production-killer: `db.ts:80` binds `id`/`user_id` swapped → server stores/retrieves **NO tasks**. Root cause of "82/82 green" misplaced: server DB/middleware/real-runSync path is **untested**. Top 3 actions: fix C1 + integration test → close sync lifecycle gaps (H1–H3) → harden client sync internals (M2–M4).
- **security-auth (20 findings, 2C/4H/6M/8L, 17 attack scenarios):** **C1** independently confirmed. **C2** is the spec-drift version of F-CODE-M1. Auth primitives are honest (PBKDF2 100k, 16-byte salt, constant-time compare, dummy-PBKDF2 mitigation, identical 401s). No CSP/HSTS/XFO/nosniff. No CSRF beyond SameSite=Lax. Spec-deferred items (rate limit, email verification, password reset, MFA, OAuth) explicitly not double-flagged.
- **requirements-tests (16 findings, 0C/2H/7M/7L):** Spec coverage 64% COVERED, 36% PARTIAL, 0% MISSING. ADR compliance 78% FOLLOWED, 11% PARTIAL, 0% DIVERGED. **H1** = F-CODE-H3 (bootstrap pull + pullSince leak). **H2** = F-CODE-M1 (sliding renewal). Test suite is REAL coverage (PBKDF2 runs at 100k iters, RTL + user-event, no shallow renders) — but the server DB layer has zero execution coverage. M6 (no D1 integration test) is the structural fix.
- **deployment-ops (18 findings, 0C/3H/6M/9L):** Schema is clean (idempotent IF NOT EXISTS, indexes match queries except one unused idx_sessions_user). CI runs all 4 gates on PR+main with Node 20 + npm cache. wrangler.toml is internally consistent. **H1** = missing .gitignore (134 MB+ on first commit). **H2** = render-icons silent failure. **H3** = no 5xx + no console.error in functions/. 12-step pre-deploy checklist provided. Deferrals are honestly documented.

### 8.3 Open Questions and Uncertainty

- **C1's true production impact:** The FK-violation path means every push 500s. The verifier confirmed the SQL semantics and the code-architecture reviewer independently re-derived the failure mode. The question that remains: is *any* test actually pushing through the real `runSync`? No — the unit suite stubs `fetch` for `App` and tests only the pure helpers; the smoke harness re-implements invariants. The C1 bug is therefore guaranteed to escape CI but the *user-visible* symptom (which exact error the user sees on a real deploy) is a function of which Cloudflare response is generated first.
- **PBKDF2 100k vs OWASP 2023 600k:** Spec §3.15 calls out the prototype-grade posture. If this app is ever deployed at non-trivial scale, bump iterations and persist the iteration count (the `pbkdf2$N$…` format already supports it). Out of scope for v1.
- **`compatibility_date` staleness:** deployment-ops notes 20 months stale; one-character risk-free bump. Confirmed: file is correct (`compatibility_date`), the L9 "false alarm" was a producer-typo catch.
- **End-to-end offline lifecycle:** §4.8 is PARTIAL. The unit suite proves "outbox survives 503" but does not exercise offline → mutation → reconnect → drain. A Playwright or Vitest-browser test would close it, but the spec §9 doesn't require one for v1.

### 8.4 What's NOT in this report

- Cloudflare account state, DNS, custom-domain configuration (out of scope).
- Bundle-size optimization, Core Web Vitals (not a stated v1 non-functional req).
- PWA install UX flow on real iOS Safari (the manifest is correct; the install-prompt UX varies by browser).
- Long-term data-retention / GDPR / data-export (out of scope per §1.2).
- The 8 spec-deferred items from security-auth (rate limit, email verification, password reset, MFA, OAuth, LWW data loss, tombstone table, 30-day sliding claim) — folded into F-CODE-M1 (sliding) and F-CODE-H2 (tombstone); the rest are explicitly deferred by `todo-req.md` §1.2 / §11.

---

## 9. Methodology note (process honesty)

This is the deliverable the user asked for. It is **not** the work of the originally assigned `general` agent for the synthesis task — that agent was killed by a 23-min timeout before producing any output. The synthesis was therefore produced by the orchestrator (Mavis) directly, using the four verified upstream reports. All findings in §3 are attributable to the source track (ID scheme), all evidence is `file:line`-cited in the upstream reports, and all four upstream reviews were independently PASS-verified by `verifier` agents that opened the cited code paths themselves. The synthesis itself was not independently re-verified by a separate verifier; the orchestrator stands behind it.
