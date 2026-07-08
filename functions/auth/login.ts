/**
 * POST /auth/login — log in an existing account (ADR-015, §4.10).
 * - 200 + Set-Cookie on success; 401 with identical message on wrong email/password.
 * - Returns the public user shape `{ id, email }`.
 */
import { authenticate, buildSessionCookie, issueSession } from '../_lib/auth';
import { getUserByEmail } from '../_lib/db';
import { unauthorized } from '../_lib/http';
import { isValidEmail } from '../_lib/validation';
import type { AppData, Env } from '../_lib/types';

interface LoginBody {
  email?: unknown;
  password?: unknown;
}

export const onRequestPost: PagesFunction<Env, string, AppData> = async (context) => {
  const { request, env, data } = context;

  let body: LoginBody;
  try {
    body = (await request.json()) as LoginBody;
  } catch {
    return unauthorized('invalid_credentials');
  }

  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (!isValidEmail(email)) return unauthorized('invalid_credentials');

  const userId = await authenticate(env.DB, email, password);
  if (!userId) return unauthorized('invalid_credentials');

  // We already trust the DB row; fetch for the public email.
  const user = await getUserByEmail(env.DB, email);
  if (!user) return unauthorized('invalid_credentials');

  const { sessionId } = await issueSession(env.DB, userId);

  data.userId = userId;
  return new Response(JSON.stringify({ user: { id: user.id, email: user.email } }), {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
      'Set-Cookie': buildSessionCookie(sessionId),
    },
  });
};
