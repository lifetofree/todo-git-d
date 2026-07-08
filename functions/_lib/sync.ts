/**
 * LWW sync engine — server side (ADR-016, §4.11).
 *
 * Contract:
 *  - Apply each push with last-write-wins (older ops silently no-op).
 *  - Return an `ack` for every op the server processed (applied OR already-current —
 *    the client must remove acked ops either way so the outbox drains).
 *  - Return `serverState` (tasks with updated_at > pullSince) and `deletedIds`
 *    (currently: deleted tasks are not retained tombstone-side; this returns []).
 *
 * Note on `deletedIds`: per §4.11 the client already filters deletes by its outbox,
 * and our delete ops are pushed here so the server stays authoritative. We do not
 * keep a tombstones table in v1, so there is nothing to surface as `deletedIds`
 * for a window the client missed. This keeps the v1 surface honest about what it
 * actually delivers; a tombstone table is a §11 candidate.
 */
import { deleteTaskLww, pullTasks, upsertTask } from './db';
import type { PushOp, SyncRequest, SyncResponse, TaskDTO } from './types';
import { isValidTaskDTO, isValidTimestamp } from './validation';

/** True if `a` is the same op kind on the same task as `b`. */
function sameOpTarget(a: PushOp, b: PushOp): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'upsert') return b.kind === 'upsert' && a.task.id === b.task.id;
  return b.kind === 'delete' && a.taskId === b.taskId;
}

/**
 * Compact a list of pushes the same way the client does: when multiple ops target
 * the same task, only the newest (by the op's updatedAt) survives. This is purely
 * an optimization — applying all of them sequentially would also be correct, but
 * compacting reduces DB round-trips.
 *
 * Exported for testing.
 */
export function compactPushes(pushes: PushOp[]): PushOp[] {
  const out: PushOp[] = [];
  for (const op of pushes) {
    const idx = out.findIndex((existing) => sameOpTarget(existing, op));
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

/** Normalize a validated PushOp into the inputs needed for a DB write. */
function opToWrite(op: PushOp): {
  kind: 'upsert' | 'delete';
  id: string;
  text?: string;
  completed?: number;
  createdAt?: string;
  updatedAt: string;
} {
  if (op.kind === 'upsert') {
    return {
      kind: 'upsert',
      id: op.task.id,
      text: op.task.text,
      completed: op.task.completed ? 1 : 0,
      createdAt: op.task.createdAt,
      updatedAt: op.task.updatedAt,
    };
  }
  return { kind: 'delete', id: op.taskId, updatedAt: op.updatedAt };
}

/**
 * Run a full sync. `userId` is the authenticated owner for every op (enforced by
 * the middleware before this is called).
 *
 * Returns `{ acks, serverState, deletedIds }`. `acks` lists every *valid* op's
 * task id (invalid/malformed ops are dropped and not acked — the client keeps
 * them in the outbox until it self-corrects, which is acceptable because a
 * well-behaved client never sends invalid ops).
 */
export async function runSync(
  db: D1Database,
  userId: string,
  body: SyncRequest,
): Promise<SyncResponse> {
  const valid: PushOp[] = [];
  const acks: string[] = [];

  for (const raw of body.pushes) {
    const op = normalizePush(raw);
    if (!op) continue; // malformed; skip silently (not acked)
    valid.push(op);
  }

  for (const op of compactPushes(valid)) {
    const w = opToWrite(op);
    if (w.kind === 'upsert') {
      await upsertTask(db, userId, {
        id: w.id,
        text: w.text!,
        completed: w.completed!,
        createdAt: w.createdAt!,
        updatedAt: w.updatedAt,
      });
    } else {
      await deleteTaskLww(db, userId, w.id, w.updatedAt);
    }
    acks.push(w.id);
  }

  const rows = await pullTasks(db, userId, body.pullSince);
  const serverState: TaskDTO[] = rows.map((r) => ({
    id: r.id,
    text: r.text,
    completed: r.completed === 1,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));

  return { acks, serverState, deletedIds: [] };
}

/** Coerce an untrusted push payload to a typed PushOp, or null if invalid. */
export function normalizePush(raw: unknown): PushOp | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const o = raw as Record<string, unknown>;
  if (o.kind === 'upsert') {
    if (!isValidTaskDTO(o.task)) return null;
    return { kind: 'upsert', task: o.task };
  }
  if (o.kind === 'delete') {
    if (typeof o.taskId !== 'string' || o.taskId.length === 0) return null;
    if (!isValidTimestamp(o.updatedAt)) return null;
    return { kind: 'delete', taskId: o.taskId, updatedAt: o.updatedAt as string };
  }
  return null;
}
