/**
 * POST /auth/logout — destroy the server session + clear the cookie (§4.10).
 * Returns 204 on success regardless of whether a session existed.
 */
import { clearSessionCookie, logout, readSessionCookie } from '../_lib/auth';
import type { AppData, Env } from '../_lib/types';

export const onRequestPost: PagesFunction<Env, string, AppData> = async (context) => {
  const { request, env, data } = context;
  const sessionId = readSessionCookie(request.headers.get('Cookie'));
  await logout(env.DB, sessionId);
  data.userId = undefined;
  return new Response(null, {
    status: 204,
    headers: { 'Set-Cookie': clearSessionCookie() },
  });
};
