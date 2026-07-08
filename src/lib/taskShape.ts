/**
 * Task type + validators (todo-req.md §5.1, §4.5 corruption policy).
 * Shared by hooks, storage, and the SyncEngine.
 */

export interface Task {
  id: string; // crypto.randomUUID(), client-generated
  text: string; // 1..500 chars, trimmed
  completed: boolean;
  createdAt: string; // ISO 8601, set on insert, never mutated
  updatedAt: string; // ISO 8601, LWW arbiter, set on every mutation
}

export const MAX_TEXT = 500;

function isNonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v.length > 0;
}

function isISO8601(v: unknown): v is string {
  if (typeof v !== 'string' || v.length === 0) return false;
  return !Number.isNaN(Date.parse(v));
}

/**
 * Validate a single task against the §5.1 shape. Drops malformed records during
 * load per the §4.5 corruption policy (the caller logs and keeps the rest).
 */
export function isValidTask(t: unknown): t is Task {
  if (typeof t !== 'object' || t === null) return false;
  const o = t as Record<string, unknown>;
  return (
    isNonEmptyString(o.id) &&
    isNonEmptyString(o.text) &&
    o.text.length <= MAX_TEXT &&
    typeof o.completed === 'boolean' &&
    isISO8601(o.createdAt) &&
    isISO8601(o.updatedAt)
  );
}
