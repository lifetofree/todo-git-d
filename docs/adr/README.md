# Architectural Decision Records

> **Canonical source:** [`../../todo-req.md`](../../todo-req.md) §3 — *"This document is the
> single source of truth for v1 and replaces the usual `ADR-*` and `GLOSSARY.md` split:
> every decision record and term is captured inline below."*

The full ADR set (ADR-001 … ADR-018) and glossary live in `todo-req.md`. Individual
`NNNN-*.md` files are **not** duplicated here to avoid drift. This index exists only to
honor the simple-sdlc workspace layout and point readers at the authoritative text.

| ADR | Title | Location |
|-----|-------|----------|
| 001 | React + Vite + TypeScript | `todo-req.md` §3.1 |
| 002 | localStorage only *(superseded by 017)* | `todo-req.md` §3.2 |
| 003 | crypto.randomUUID() for IDs | `todo-req.md` §3.3 |
| 004 | Tailwind CSS v4 | `todo-req.md` §3.4 |
| 005 | useState in App + props down *(amended)* | `todo-req.md` §3.5 |
| 006 | Inline edit UX | `todo-req.md` §3.6 |
| 007 | Light + dark themes with manual toggle | `todo-req.md` §3.7 |
| 008 | Incomplete-first sort | `todo-req.md` §3.8 |
| 009 | Native confirm() for deletes | `todo-req.md` §3.9 |
| 010 | PWA installable + offline app shell *(amended)* | `todo-req.md` §3.10 |
| 011 | Vitest + RTL + PWA validation | `todo-req.md` §3.11 |
| 012 | Slate + indigo palette | `todo-req.md` §3.12 |
| 013 | Cloudflare Pages *(superseded by 018)* | `todo-req.md` §3.13 |
| 014 | "Clear completed" with confirm() | `todo-req.md` §3.14 |
| 015 | Self-built email/password auth (PBKDF2, sessions) | `todo-req.md` §3.15 |
| 016 | Last-write-wins sync | `todo-req.md` §3.16 |
| 017 | Offline-first via localStorage + LWW sync to D1 | `todo-req.md` §3.17 |
| 018 | Pages Functions + D1 *(supersedes 013)* | `todo-req.md` §3.18 |

## Change control

Per simple-sdlc escalation rules: **no schema or routing changes ship without
Architect approval, recorded as an ADR.** New ADRs are appended to `todo-req.md`
§3 (continuing the numbering) — not added here.
