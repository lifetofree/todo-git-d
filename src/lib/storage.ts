/**
 * localStorage-backed persistence (ADR-017, §4.5, §5.4).
 *
 * Versioned keys (`todo-r:v1:*`) so a future `v2` can run a one-shot migration.
 * The loader never mutates stored data on read — it validates in memory and
 * drops malformed items, logging once per drop.
 */
import type { Task } from './taskShape';
import { isValidTask } from './taskShape';

export const KEYS = {
  tasks: 'todo-r:v1:tasks',
  theme: 'todo-r:v1:theme',
  session: 'todo-r:v1:session',
  outbox: 'todo-r:v1:outbox',
} as const;

export type Theme = 'light' | 'dark' | 'system';

/** Outbox op: append-compacted by the SyncEngine before each push. */
export type OutboxOp =
  | { kind: 'upsert'; task: Task }
  | { kind: 'delete'; taskId: string; updatedAt: string };

/** Safe read; returns null if the key is missing or unreadable. */
function readKey(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeKey(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* quota or privacy mode — best effort; offline store may fail silently. */
  }
}

function removeKey(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    /* noop */
  }
}

/**
 * Load tasks from `todo-r:v1:tasks`. Per §4.5:
 *  - `JSON.parse` failure or non-array payload → treat as empty, warn once,
 *    do NOT overwrite the stored value.
 *  - Per-item validation failure → drop the offending item(s), warn per drop,
 *    keep the rest.
 */
export function loadTasks(): Task[] {
  const raw = readKey(KEYS.tasks);
  if (raw == null) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    console.warn('[todo-r] tasks payload failed JSON.parse; treating as empty.');
    return [];
  }
  if (!Array.isArray(parsed)) {
    console.warn('[todo-r] tasks payload is not an array; treating as empty.');
    return [];
  }
  const valid: Task[] = [];
  for (const item of parsed) {
    if (isValidTask(item)) {
      valid.push(item);
    } else {
      console.warn('[todo-r] dropping malformed task during load:', item);
    }
  }
  return valid;
}

export function saveTasks(tasks: Task[]): void {
  writeKey(KEYS.tasks, JSON.stringify(tasks));
}

export function loadOutbox(): OutboxOp[] {
  const raw = readKey(KEYS.outbox);
  if (raw == null) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed as OutboxOp[];
  } catch {
    /* fall through */
  }
  return [];
}

export function saveOutbox(ops: OutboxOp[]): void {
  writeKey(KEYS.outbox, JSON.stringify(ops));
}

export function loadTheme(): Theme {
  const raw = readKey(KEYS.theme);
  if (raw === 'light' || raw === 'dark' || raw === 'system') return raw;
  return 'system';
}

export function saveTheme(theme: Theme): void {
  writeKey(KEYS.theme, theme);
}

export interface SessionCache {
  userId: string;
  email: string;
}

export function loadSession(): SessionCache | null {
  const raw = readKey(KEYS.session);
  if (raw == null) return null;
  try {
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed === 'object' &&
      typeof (parsed as SessionCache).userId === 'string' &&
      typeof (parsed as SessionCache).email === 'string'
    ) {
      return parsed as SessionCache;
    }
  } catch {
    /* noop */
  }
  return null;
}

export function saveSession(s: SessionCache): void {
  writeKey(KEYS.session, JSON.stringify(s));
}

/** Clear user-scoped local state (logout, §4.10). */
export function clearUserData(): void {
  removeKey(KEYS.tasks);
  removeKey(KEYS.outbox);
  removeKey(KEYS.session);
}
