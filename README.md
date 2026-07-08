# Todo-R

A multi-user, offline-capable **todo PWA** with self-built email/password auth and
last-write-wins (LWW) sync to **Cloudflare D1**. Frontend is React + Vite +
TypeScript + Tailwind v4; backend is Cloudflare Pages Functions (same origin as
the SPA, so cookie auth works with no CORS).

> **Spec:** [`todo-req.md`](./todo-req.md) is the single source of truth for v1 —
> it replaces the usual `ADR-*` and `GLOSSARY.md` split. ADRs 001–018 live in §3.

## Features (v1)

- Public signup / login / logout (PBKDF2-SHA-256, server-side sessions).
- Per-user task list: add, edit (inline), complete, delete, clear completed.
- Offline-first: reads/writes hit `localStorage` immediately; a SyncEngine drains
  the outbox to D1 and pulls server changes (LWW per task) on reconnect.
- Installable PWA (manifest + service worker via `vite-plugin-pwa`).
- Light / dark / system theme toggle.
- Incomplete-first sort, native `confirm()` for destructive actions.

## Quick start

```bash
npm install
npm run dev            # Vite frontend only (no API)
# or, with the API + local D1:
npm run build && npm run dev:api
```

Open http://localhost:5173 (`dev`) or http://localhost:8788 (`dev:api`).

## Scripts

| Script | Purpose |
|--------|---------|
| `npm run dev` | Vite dev server (frontend only). |
| `npm run dev:api` | Serve `dist/` + Pages Functions + local D1, proxying to Vite. |
| `npm run build` | `prebuild` regenerates icons, then `vite build` → `dist/`. |
| `npm run preview` | Preview the production build. |
| `npm run test` | Vitest unit + component suite. |
| `npm run test:watch` | Vitest in watch mode. |
| `npm run typecheck` | `tsc --noEmit` (strict). |
| `npm run lint` | ESLint (advisory in v1). |
| `node scripts/test-worker.mjs` | QA smoke harness (no runtime needed). |
| `npm run render-icons` | Regenerate PNG icons from `scripts/*.svg` (sharp). |
| `npm run deploy` | Build + `wrangler pages deploy dist`. |
| `npm run db:migrate:local` | Apply `migrations/` to local D1. |
| `npm run db:migrate:remote` | Apply `migrations/` to remote D1. |

## One-time setup (Cloudflare)

This pass ships **code + config only** — no Cloudflare resources are created.
`wrangler.toml` has a placeholder `database_id`. To deploy:

```bash
npx wrangler login
npx wrangler d1 create todo-r-db          # copy the printed id → wrangler.toml
npx wrangler pages project create todo-r
npm run db:migrate:remote                 # apply migrations/0001_init.sql
npm run deploy
```

No secrets are required in v1 (session IDs are random UUIDs stored in D1; no
signing key). If future secrets are needed: `npx wrangler pages secret put NAME`.

## Project layout

```
todo-git-d/
  todo-req.md            # spec + ADRs (single source of truth)
  index.html
  migrations/0001_init.sql
  functions/             # Pages Functions = the Worker API (ADR-018)
    _middleware.ts       # auth: resolves userId from cookie
    _lib/{db,auth,validation,sync,http,types}.ts
    auth/{signup,login,logout,me}.ts
    tasks/sync.ts        # POST /tasks/sync (push+pull, LWW)
  src/
    App.tsx, main.tsx, styles.css, version.ts
    components/{Header,TaskInput,TaskRow,Footer,AuthForms}.tsx
    hooks/{useTheme,useOnlineStatus,useAuth,useTasks}.ts
    lib/{taskShape,uuid,storage,auth,sync}.ts
    test/*.{test.ts,test.tsx}   # Vitest suite
  scripts/{render-icons.mjs,test-worker.mjs,icon-source.svg,icon-maskable-source.svg}
  public/icons/          # generated PNGs (do not edit; see scripts/render-icons.mjs)
  wrangler.toml
```

## API

| Method + path | Auth | Purpose |
|---------------|------|---------|
| `POST /auth/signup` | — | Register; sets `todo_session` cookie. |
| `POST /auth/login` | — | Log in; sets cookie. |
| `POST /auth/logout` | — | Destroy session; clears cookie. |
| `GET /auth/me` | cookie | Resolve current user (boot check). |
| `POST /tasks/sync` | cookie | Push outbox + pull server state (LWW). |

## Testing

`npm run test` runs the Vitest suite covering: task shape validation, storage
round-trips + corruption fallback, sync compaction + LWW merge + retry, server
auth (PBKDF2 round-trip, constant-time compare, validation), the App component
behaviors (add/edit/delete/clear/theme/sort/empty-state), and PWA manifest +
icon presence. `node scripts/test-worker.mjs` is a dependency-free smoke harness
that re-derives the core invariants independently.

## License

Personal project. Not licensed for redistribution.
