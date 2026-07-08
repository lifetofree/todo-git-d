/**
 * POST /auth/signup — register a new account (ADR-015, §4.10).
 * - Validates email + password (>= 8 chars).
 * - 409 on duplicate email, 400 on invalid input, 201 + Set-Cookie on success.
 */
import { getUserByEmail, insertUser } from '../_lib/db';
import {
  buildSessionCookie,
  hashPassword,
  issueSession,
  nowIso,
} from '../_lib/auth';
import { badRequest, conflict } from '../_lib/http';
import { isValidEmail, isValidPassword } from '../_lib/validation';
import type { AppData, Env } from '../_lib/types';

interface SignupBody {
  email?: unknown;
  password?: unknown;
}

export const onRequestPost: PagesFunction<Env, string, AppData> = async (context) => {
  const { request, env, data } = context;

  let body: SignupBody;
  try {
    body = (await request.json()) as SignupBody;
  } catch {
    return badRequest('invalid_input');
  }

  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = body.password;
  if (!isValidEmail(email) || !isValidPassword(password)) {
    return badRequest('invalid_input');
  }

  const existing = await getUserByEmail(env.DB, email);
  if (existing) return conflict('email_taken');

  const userId = crypto.randomUUID();
  const passwordHash = await hashPassword(password);
  await insertUser(env.DB, {
    id: userId,
    email,
    passwordHash,
    createdAt: nowIso(),
  });

  const { sessionId } = await issueSession(env.DB, userId);

  const headers = new Headers({ Location: '/' });
  headers.append('Set-Cookie', buildSessionCookie(sessionId));

  data.userId = userId;
  return new Response(JSON.stringify({ user: { id: userId, email } }), {
    status: 201,
    headers,
  });
};
