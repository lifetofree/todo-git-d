# STATUS — Todo-R Sprint Tracker

> Single source of truth for product specs and decisions: [`todo-req.md`](./todo-req.md).
> This file tracks sprint progress against that spec.

## Constraint (this pass)
**Deploy completed.** Cloudflare resources created and first deployment live.
- D1 database: `todo-r-db` (f7dce370-e599-4367-acd4-64d6f758944d) with migrations applied.
- Pages project: `todo-git-d` deployed at https://todo-git-d.pages.dev
- GitHub secrets required for CI deploy: `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID`.

---

## Phases

| # | Phase | Status | Notes |
|---|-------|--------|-------|
| 1 | Product Inception | ✅ Done | [`todo-req.md`](./todo-req.md) §4.1–4.11 + glossary + ADRs 001–018. |
| 2 | Architectural Design | ✅ Done | [`migrations/0001_init.sql`](./migrations/0001_init.sql), [`docs/adr/README.md`](./docs/adr/README.md) (indexes todo-req.md §3), [`wrangler.toml`](./wrangler.toml). |
| 3 | Backend (Pages Functions) | ✅ Done | [`functions/`](./functions/) — `_lib/{db,auth,validation,sync,http,types}.ts`, `_middleware.ts`, `auth/*`, `tasks/sync.ts`. LWW via SQL `WHERE updated_at`. |
| 4 | Frontend (React + Vite + TS + Tailwind v4) | ✅ Done | [`src/`](./src/) — `lib/`, `hooks/`, `components/`, `App.tsx`, `main.tsx`, `styles.css`. |
| 5 | PWA assets + build tooling | ✅ Done | [`scripts/render-icons.mjs`](./scripts/render-icons.mjs) (sharp, `prebuild`), source SVGs, manifest via `vite-plugin-pwa` in [`vite.config.ts`](./vite.config.ts). |
| 6 | QA — Vitest suite + smoke harness | ✅ Done | [`src/test/*`](./src/test/) (taskShape, storage, sync, auth, App, pwa), [`scripts/test-worker.mjs`](./scripts/test-worker.mjs). |
| 7 | DevOps — CI/CD | ✅ Done | [`.github/workflows/ci.yml`](./.github/workflows/ci.yml) now verifies PRs and deploys `main` to Cloudflare Pages after D1 migrations. |
| 8 | Docs | ✅ Done | [`README.md`](./README.md), [`CHANGELOG.md`](./CHANGELOG.md). |
| 9 | Verification | ✅ Done | Gates passed: `lint`, `typecheck`, `test` 82/82, smoke 9/9, `build` 12 entries. D1 database created and migrations applied. Project deployed to todo-git-d.pages.dev. |

---

## Verification gates (must be green before "Done")
- `npm install` — install deps (first time only). ✅
- `npm run lint` — ESLint, 0 errors. ✅
- `npm run typecheck` — TS strict, 0 errors. ✅
- `npm run test` — all Vitest suites pass. ✅ (82/82)
- `node scripts/test-worker.mjs` — smoke harness passes. ✅ (9/9)
- `npm run build` — `dist/` produced (icons regenerated via `prebuild`). ✅ (12 precache entries)

---

## Blockers
- (none)

---

## Retrospective
- Deployment ready: CI/CD workflow configured with deploy-on-main.
- D1 database created and migrations applied successfully.
- Pages Functions deployed; `/auth/me` returns expected 401 without auth.
- Remaining: configure `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` GitHub secrets for automated CI deploy.

---

## Process note
This sprint was executed via the [`simple-sdlc`](https://github.com/) skill: seven
roles, six phases, TDD, file-ownership boundaries, and an Architect escalation
gate for schema/routing changes. The skill's bundled *technical constraints*
(JWT/`jose`, `bcryptjs`, GMT+7, 50-user cap, 1.0–10.0 ratings) describe its sample
"task-logger" app and were **intentionally not** applied — `todo-req.md` is the
authoritative spec and overrides them (PBKDF2, session cookies, no tz offset, no
user cap, no ratings). The SDLC *process* was followed; the *product* is Todo-R.
