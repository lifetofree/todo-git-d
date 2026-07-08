/**
 * POST /tasks/sync — push outbox + pull server changes, LWW (§4.11, ADR-016).
 * Middleware has already authenticated `data.userId`.
 *
 * Body: `{ pushes: PushOp[], pullSince?: string | null }`.
 * Response: `{ acks: string[], serverState: TaskDTO[], deletedIds: string[] }`.
 */
import { ok, unauthorized } from '../_lib/http';
import { runSync } from '../_lib/sync';
import type { AppData, Env, SyncRequest } from '../_lib/types';
import { isValidSyncBody } from '../_lib/validation';

export const onRequestPost: PagesFunction<Env, string, AppData> = async (context) => {
  const { request, env, data } = context;
  const userId = data.userId;
  if (!userId) return unauthorized('unauthorized');

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    body = { pushes: [] };
  }
  if (!isValidSyncBody(body)) {
    return new Response(JSON.stringify({ error: 'invalid_input' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const result = await runSync(env.DB, userId, body as SyncRequest);
  return ok(result);
};
