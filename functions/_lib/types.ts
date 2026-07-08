/**
 * Cloudflare Pages Functions environment bindings.
 * `Env` is the shape every handler reads from `context.env`.
 */
export interface Env {
  /** D1 database binding configured in wrangler.toml (ADR-018). */
  DB: D1Database;
}

/**
 * Per-request data populated by the middleware (the authenticated user id, if any).
 * Parameterizing `PagesFunction<Env, string, AppData>` gives handlers a typed `data`.
 * The index signature is required to satisfy the `Record<string, unknown>` constraint.
 */
export interface AppData extends Record<string, unknown> {
  userId?: string;
  email?: string;
}

/**
 * Row shape for the `tasks` table (todo-req.md §5.2).
 * `completed` is an integer (0/1) because SQLite has no BOOL.
 */
export interface TaskRow {
  id: string;
  user_id: string;
  text: string;
  completed: number;
  created_at: string;
  updated_at: string;
}

/** Public task shape returned to the client (todo-req.md §5.1). */
export interface TaskDTO {
  id: string;
  text: string;
  completed: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  created_at: string;
}

export interface SessionRow {
  id: string;
  user_id: string;
  created_at: string;
  expires_at: string;
}

/** Client→server push payload for a single task op. */
export type PushOp =
  | { kind: 'upsert'; task: TaskDTO }
  | { kind: 'delete'; taskId: string; updatedAt: string };

/** Body of `POST /tasks/sync` (todo-req.md §4.11). */
export interface SyncRequest {
  pushes: PushOp[];
  /** ISO timestamp; only rows with updated_at strictly greater are returned. */
  pullSince?: string | null;
}

/** Response of `POST /tasks/sync`. */
export interface SyncResponse {
  /** Task IDs whose op was acknowledged (applied or already-current). */
  acks: string[];
  /** Tasks changed server-side since pullSince (LWW applied on client). */
  serverState: TaskDTO[];
  /** Task IDs deleted server-side since pullSince. */
  deletedIds: string[];
}

/** Normalize a stored integer-completed row to the client TaskDTO shape. */
export function toDTO(row: TaskRow): TaskDTO {
  return {
    id: row.id,
    text: row.text,
    completed: row.completed === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
