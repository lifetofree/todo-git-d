/**
 * D1 query helpers (todo-req.md §5.2, §4.10, §4.11).
 * Thin wrappers so handlers stay declarative and tests can mock `DB`.
 */
import type { SessionRow, TaskRow, UserRow } from './types';

export const QUERIES = {
  insertUser:
    'INSERT INTO users (id, email, password_hash, created_at) VALUES (?, ?, ?, ?)',
  getUserByEmail: 'SELECT * FROM users WHERE email = ?',
  getUserById: 'SELECT * FROM users WHERE id = ?',
  insertSession:
    'INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
  getSession: 'SELECT * FROM sessions WHERE id = ?',
  deleteSession: 'DELETE FROM sessions WHERE id = ?',
  upsertTask: `INSERT INTO tasks (id, user_id, text, completed, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id, id) DO UPDATE SET
      text = excluded.text,
      completed = excluded.completed,
      updated_at = excluded.updated_at
    WHERE excluded.updated_at >= tasks.updated_at`,
  deleteTaskLww:
    'DELETE FROM tasks WHERE id = ? AND user_id = ? AND updated_at <= ?',
  pullTasksSince:
    'SELECT * FROM tasks WHERE user_id = ? AND updated_at > ? ORDER BY updated_at ASC',
  pullAllTasks: 'SELECT * FROM tasks WHERE user_id = ? ORDER BY updated_at ASC',
} as const;

export async function insertUser(
  db: D1Database,
  user: { id: string; email: string; passwordHash: string; createdAt: string },
): Promise<void> {
  await db
    .prepare(QUERIES.insertUser)
    .bind(user.id, user.email, user.passwordHash, user.createdAt)
    .run();
}

export async function getUserByEmail(db: D1Database, email: string): Promise<UserRow | null> {
  return (await db.prepare(QUERIES.getUserByEmail).bind(email).first<UserRow>()) ?? null;
}

export async function getUserById(db: D1Database, id: string): Promise<UserRow | null> {
  return (await db.prepare(QUERIES.getUserById).bind(id).first<UserRow>()) ?? null;
}

export async function createSession(
  db: D1Database,
  session: { id: string; userId: string; createdAt: string; expiresAt: string },
): Promise<void> {
  await db
    .prepare(QUERIES.insertSession)
    .bind(session.id, session.userId, session.createdAt, session.expiresAt)
    .run();
}

export async function getSession(db: D1Database, id: string): Promise<SessionRow | null> {
  return (await db.prepare(QUERIES.getSession).bind(id).first<SessionRow>()) ?? null;
}

export async function deleteSession(db: D1Database, id: string): Promise<void> {
  await db.prepare(QUERIES.deleteSession).bind(id).run();
}

/** Apply an upsert op with LWW via `ON CONFLICT … WHERE excluded.updated_at >= tasks.updated_at`. */
export async function upsertTask(
  db: D1Database,
  userId: string,
  t: {
    id: string;
    text: string;
    completed: number; // 0/1
    createdAt: string;
    updatedAt: string;
  },
): Promise<void> {
  await db
    .prepare(QUERIES.upsertTask)
    .bind(userId, t.id, t.text, t.completed, t.createdAt, t.updatedAt)
    .run();
}

/** LWW delete: only removes the row if its stored updated_at is not newer than the op. */
export async function deleteTaskLww(
  db: D1Database,
  userId: string,
  taskId: string,
  updatedAt: string,
): Promise<void> {
  await db.prepare(QUERIES.deleteTaskLww).bind(taskId, userId, updatedAt).run();
}

export async function pullTasks(
  db: D1Database,
  userId: string,
  pullSince: string | null | undefined,
): Promise<TaskRow[]> {
  const stmt =
    pullSince == null || pullSince === ''
      ? db.prepare(QUERIES.pullAllTasks).bind(userId)
      : db.prepare(QUERIES.pullTasksSince).bind(userId, pullSince);
  const { results } = await stmt.all<TaskRow>();
  return results;
}
