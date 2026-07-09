# Changelog

All notable changes to Todo-R. Dates are ISO 8601 (UTC). Format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [1.0.0] — 2026-07-06

### Added
- Initial implementation of the v1 spec ([`todo-req.md`](./todo-req.md)).
- **Auth**: self-built email/password — PBKDF2-SHA-256 (100k iterations, 16-byte
  salt), server-side sessions in D1, `todo_session` HttpOnly cookie (30-day
  sliding renewal), constant-time compare. (ADR-015)
- **Tasks**: add, inline edit (Enter/blur commit, Escape cancel, empty-cancel,
  unchanged-no-op, 500-char cap), complete/un-complete, delete (`confirm()`),
  clear completed (gated + `confirm()`). (§4.1–4.4, 4.9)
- **Offline-first sync**: `localStorage` tier + SyncEngine with append-compacted
  outbox, LWW merge on pull, debounced (1.5s) / `online` / manual triggers;
  401 → logout, 5xx → retry-on-next-trigger. (ADR-016/017, §4.11)
- **PWA**: installable manifest (indigo/slate identity), service worker via
  `vite-plugin-pwa` (app-shell caching only), icon PNGs generated from SVG via
  `sharp` in a `prebuild` step. (ADR-010, §7)
- **UI**: React + Vite + TypeScript + Tailwind v4, light/dark/system theme
  toggle, incomplete-first sort, empty-state hint, mobile-first layout. (§6)
- **Backend**: Cloudflare Pages Functions + D1, same-origin (no CORS),
  `/auth/*` + `/tasks/sync` endpoints with auth middleware. (ADR-018)
- **Testing**: Vitest suite (taskShape, storage, sync, auth, App component,
  PWA manifest) + dependency-free smoke harness (`scripts/test-worker.mjs`).
- **CI**: GitHub Actions workflow (typecheck, lint, test, smoke, build) + deploy-on-main to
   Cloudflare Pages with D1 migrations. Requires `CLOUDFLARE_API_TOKEN` and
   `CLOUDFLARE_ACCOUNT_ID` secrets.

### Notes
- v1 is explicitly prototype-grade: no email verification, password reset, rate
  limiting, or per-field conflict resolution. See `todo-req.md` §1.2 and §11.
