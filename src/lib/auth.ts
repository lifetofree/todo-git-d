/**
 * Client-side auth API calls (§4.10).
 * Thin fetch wrappers; cookies are HttpOnly so the JS never touches the token.
 */

export interface PublicUser {
  id: string;
  email: string;
}

export class AuthError extends Error {
  constructor(
    public status: number,
    public code: string,
  ) {
    super(code);
    this.name = 'AuthError';
  }
}

async function parseError(res: Response): Promise<never> {
  let code = 'request_failed';
  try {
    const body = (await res.json()) as { error?: string };
    if (body?.error) code = body.error;
  } catch {
    /* keep default */
  }
  throw new AuthError(res.status, code);
}

export async function signup(email: string, password: string): Promise<PublicUser> {
  const res = await fetch('/auth/signup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
    credentials: 'same-origin',
  });
  if (!res.ok) return parseError(res);
  const body = (await res.json()) as { user: PublicUser };
  return body.user;
}

export async function login(email: string, password: string): Promise<PublicUser> {
  const res = await fetch('/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
    credentials: 'same-origin',
  });
  if (!res.ok) return parseError(res);
  const body = (await res.json()) as { user: PublicUser };
  return body.user;
}

export async function logout(): Promise<void> {
  await fetch('/auth/logout', { method: 'POST', credentials: 'same-origin' });
}

export async function me(): Promise<PublicUser | null> {
  const res = await fetch('/auth/me', { credentials: 'same-origin' });
  if (res.status === 401) return null;
  if (!res.ok) return parseError(res);
  const body = (await res.json()) as { user: PublicUser };
  return body.user;
}
