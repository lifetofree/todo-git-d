/**
 * Pages Functions middleware (ADR-015, §4.10).
 *
 * Resolves the authenticated user from the `todo_session` cookie and stashes it
 * on `context.data`. Routes under `/tasks/*` and `/auth/me` require an active
 * session; everything else (`/auth/login`, `/auth/signup`, `/auth/logout`, static
 * assets) passes through.
 *
 * Per Pages Functions: file is `_middleware.ts` at the functions root.
 */
import { resolveSession, readSessionCookie } from './_lib/auth';
import { unauthorized } from './_lib/http';
import type { AppData, Env } from './_lib/types';

/** True for paths that require an authenticated session. */
function requiresAuth(pathname: string): boolean {
  return pathname.startsWith('/tasks') || pathname === '/auth/me';
}

export const onRequest: PagesFunction<Env, string, AppData> = async (context) => {
  const { request, env, data } = context;

  const sessionId = readSessionCookie(request.headers.get('Cookie'));
  const resolved = await resolveSession(env.DB, sessionId);
  if (resolved) {
    data.userId = resolved.userId;
  }

  const path = new URL(request.url).pathname;
  if (requiresAuth(path) && !data.userId) {
    return unauthorized('unauthorized');
  }

  return context.next();
};
