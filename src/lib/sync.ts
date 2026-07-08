/**
 * SyncEngine — drain outbox + pull server state with last-write-wins (§4.11, ADR-016/017).
 *
 * Triggers (orchestrated by useTasks): on boot, debounced 1.5s after a mutation,
 * on the browser `online` event, and via manual "Sync now".
 *
 * Pure-ish helpers (`compactOutbox`, `mergeServerState`) are exported for unit
 * testing; `pushPull` performs the network round-trip.
 */
import type { Task } from './taskShape';
import {
  KEYS,
  loadOutbox,
  loadTasks,
  saveOutbox,
  saveTasks,
  type OutboxOp,
} from './storage';

export interface ServerTask {
  id: string;
  text: string;
  completed: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SyncResponse {
  acks: string[];
  serverState: ServerTask[];
  deletedIds: string[];
}

export class SyncAuthError extends Error {
  constructor() {
    super('sync_unauthorized');
    this.name = 'SyncAuthError';
  }
}

/** Read the pull cursor (latest server-seen updatedAt) from localStorage. */
function readPullSince(): string | null {
  try {
    return localStorage.getItem('todo-r:v1:pullSince');
  } catch {
    return null;
  }
}

function writePullSince(ts: string): void {
  try {
    localStorage.setItem('todo-r:v1:pullSince', ts);
  } catch {
    /* best effort */
  }
}

/** Newest updatedAt across current tasks + outbox, or null if empty. */
export function newestUpdatedAt(tasks: Task[], outbox: OutboxOp[]): string | null {
  let newest: string | null = null;
  for (const t of tasks) {
    if (!newest || t.updatedAt > newest) newest = t.updatedAt;
  }
  for (const op of outbox) {
    const ts = op.kind === 'upsert' ? op.task.updatedAt : op.updatedAt;
    if (!newest || ts > newest) newest = ts;
  }
  return newest;
}

/**
 * Compact the outbox the way the client does before pushing:
 *  - newer upsert replaces older upsert for the same task;
 *  - a delete for a task supersedes any prior upsert for it (and vice versa by ts);
 *  - order is preserved for unrelated ops.
 *
 * Two ops "target" the same task if they share kind+id (upsert/upsert) or one is
 * a delete on the other's id.
 */
export function compactOutbox(ops: OutboxOp[]): OutboxOp[] {
  const out: OutboxOp[] = [];
  const indexOf = (taskId: string) =>
    out.findIndex((o) =>
      o.kind === 'upsert' ? o.task.id === taskId : o.taskId === taskId,
    );
  for (const op of ops) {
    const id = op.kind === 'upsert' ? op.task.id : op.taskId;
    const idx = indexOf(id);
    if (idx === -1) {
      out.push(op);
      continue;
    }
    const existing = out[idx];
    const exTs = existing.kind === 'upsert' ? existing.task.updatedAt : existing.updatedAt;
    const opTs = op.kind === 'upsert' ? op.task.updatedAt : op.updatedAt;
    if (opTs >= exTs) out[idx] = op;
  }
  return out;
}

/**
 * Merge server-state into the local task list with LWW (§4.11 Pull).
 *  - For `serverState`: overwrite the local row unless a pending outbox op for
 *    that task is newer (an offline edit not yet pushed wins).
 *  - For `deletedIds`: remove the local row UNLESS it still has a pending outbox
 *    op (an offline edit not yet pushed wins over the server-side delete).
 *
 * Returns the merged list; the caller persists it.
 */
export function mergeServerState(
  local: Task[],
  server: ServerTask[],
  deletedIds: string[],
  outbox: OutboxOp[],
): Task[] {
  const byId = new Map<string, Task>();
  for (const t of local) byId.set(t.id, t);

  const pendingTsByTask = new Map<string, string>();
  for (const op of outbox) {
    const id = op.kind === 'upsert' ? op.task.id : op.taskId;
    const ts = op.kind === 'upsert' ? op.task.updatedAt : op.updatedAt;
    const prev = pendingTsByTask.get(id);
    if (!prev || ts > prev) pendingTsByTask.set(id, ts);
  }

  // Pull: apply server updates unless a pending op is newer.
  for (const s of server) {
    const pending = pendingTsByTask.get(s.id);
    if (pending && pending > s.updatedAt) continue; // local edit wins
    const existing = byId.get(s.id);
    if (!existing || s.updatedAt >= existing.updatedAt) {
      byId.set(s.id, { ...s });
    }
  }

  // Deletes: drop unless a pending op still references the task.
  for (const id of deletedIds) {
    if (pendingTsByTask.has(id)) continue; // offline edit not yet pushed wins
    byId.delete(id);
  }

  return Array.from(byId.values());
}

/** Shape the outbox into the wire `pushes` payload. */
function toPushes(ops: OutboxOp[]): unknown[] {
  return ops.map((op) =>
    op.kind === 'upsert' ? { kind: 'upsert', task: op.task } : { ...op },
  );
}

export interface PushPullResult {
  ok: true;
  acks: string[];
  serverState: ServerTask[];
  deletedIds: string[];
}

/**
 * Perform one push+pull round-trip. Reads from localStorage, compacts the outbox,
 * POSTs to `/tasks/sync`, then merges the response back. Persists tasks, outbox,
 * and the pull cursor. Throws `SyncAuthError` on 401 (caller logs out); other
 * failures bubble as network errors (caller leaves the outbox intact to retry).
 */
export async function pushPull(): Promise<PushPullResult> {
  const outboxRaw = loadOutbox();
  const compacted = compactOutbox(outboxRaw);
  const pullSince = readPullSince();

  const res = await fetch('/tasks/sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pushes: toPushes(compacted), pullSince }),
    credentials: 'same-origin',
  });

  if (res.status === 401) throw new SyncAuthError();
  if (!res.ok) throw new Error(`sync_failed_${res.status}`);

  const body = (await res.json()) as SyncResponse;
  const acked = new Set(body.acks);

  // Remove acked ops from the outbox; keep any that weren't acked.
  const remaining = compacted.filter((op) => {
    const id = op.kind === 'upsert' ? op.task.id : op.taskId;
    return !acked.has(id);
  });

  const local = loadTasks();
  const merged = mergeServerState(local, body.serverState, body.deletedIds, remaining);

  saveTasks(merged);
  saveOutbox(remaining);

  const newest = newestUpdatedAt(merged, remaining);
  if (newest) writePullSince(newest);

  return {
    ok: true,
    acks: body.acks,
    serverState: body.serverState,
    deletedIds: body.deletedIds,
  };
}

/** Wipe the pull cursor + outbox on logout so the next login bootstraps clean. */
export function resetSyncState(): void {
  try {
    localStorage.removeItem(KEYS.outbox);
    localStorage.removeItem('todo-r:v1:pullSince');
  } catch {
    /* noop */
  }
}
