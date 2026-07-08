/**
 * GET /auth/me — current session check (§4.10).
 * Middleware already verified the session and set `data.userId`.
 * Returns 200 `{ user: { id, email } }`, or 401 if unauthenticated (middleware).
 */
import { getUserById } from '../_lib/db';
import { ok, unauthorized } from '../_lib/http';
import type { AppData, Env } from '../_lib/types';

export const onRequestGet: PagesFunction<Env, string, AppData> = async (context) => {
  const { env, data } = context;
  const userId = data.userId;
  if (!userId) return unauthorized('unauthorized');

  const user = await getUserById(env.DB, userId);
  if (!user) return unauthorized('unauthorized');

  return ok({ user: { id: user.id, email: user.email } });
};
