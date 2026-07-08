-- Migration 0001: initial schema for Todo-R (todo-req.md §5.2)
-- Applies to Cloudflare D1 via `npm run db:migrate:remote` (or :local).

-- users: email/password auth (prototype-grade; ADR-015)
CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,          -- crypto.randomUUID()
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,             -- "pbkdf2$100000$<base64-salt>$<base64-hash>"
  created_at    TEXT NOT NULL              -- ISO 8601
);

-- sessions: server-side session cookies (revocable, HttpOnly)
CREATE TABLE IF NOT EXISTS sessions (
  id         TEXT PRIMARY KEY,             -- crypto.randomUUID(), the cookie value
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

-- tasks: per-user, LWW by updated_at (ADR-016)
CREATE TABLE IF NOT EXISTS tasks (
  id          TEXT NOT NULL,               -- client-generated crypto.randomUUID()
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text        TEXT NOT NULL,
  completed   INTEGER NOT NULL DEFAULT 0,  -- 0/1 (SQLite has no BOOL)
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,               -- LWW arbiter; set on every write
  PRIMARY KEY (user_id, id)                -- task IDs unique per user, not globally
);

CREATE INDEX IF NOT EXISTS idx_tasks_user_updated ON tasks(user_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
