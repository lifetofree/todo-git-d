/**
 * Self-built auth helpers (ADR-015).
 * - PBKDF2-SHA-256 via Web Crypto, 100k iterations, 16-byte per-user salt.
 * - Stored as `pbkdf2$100000$<base64-salt>$<base64-hash>`.
 * - Constant-time compare via a manual XOR loop (Web Crypto has no constant-time compare).
 */
import { createSession, deleteSession, getSession, getUserByEmail } from './db';

const PBKDF2_ITERATIONS = 100_000;
const SALT_BYTES = 16;
const KEY_BYTES = 32;
export const SESSION_COOKIE = 'todo_session';
export const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days (sliding)

function bufToBase64(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function base64ToBuf(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const buf = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buf);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function pbkdf2(salt: Uint8Array<ArrayBuffer>, password: string): Promise<ArrayBuffer> {
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveBits'],
  );
  return crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
    keyMaterial,
    KEY_BYTES * 8,
  );
}

/** Hash a password, returning the full stored string `pbkdf2$100000$<salt>$<hash>`. */
export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const hash = await pbkdf2(salt, password);
  return `pbkdf2$${PBKDF2_ITERATIONS}$${bufToBase64(salt)}$${bufToBase64(hash)}`;
}

export interface ParsedHash {
  iterations: number;
  salt: Uint8Array<ArrayBuffer>;
  hash: Uint8Array<ArrayBuffer>;
}

/** Parse a stored `pbkdf2$…$…$…` string. Returns null on malformed input. */
export function parseStoredHash(stored: string): ParsedHash | null {
  const parts = stored.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2') return null;
  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations <= 0) return null;
  const salt = base64ToBuf(parts[2]);
  const hash = base64ToBuf(parts[3]);
  if (salt.length === 0 || hash.length === 0) return null;
  return { iterations, salt, hash };
}

/** Constant-time compare over equal-length byte arrays (ADR-015). */
export function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  // Compare lengths without early-exit on content. Worst case is a fixed scan.
  if (a.length !== b.length) {
    // Still walk the shorter to avoid a timing signal tied to *content*.
    const max = Math.max(a.length, b.length);
    let mismatch = 1;
    for (let i = 0; i < max; i += 1) {
      const av = i < a.length ? a[i] : 0;
      const bv = i < b.length ? b[i] : 0;
      mismatch |= av ^ bv;
    }
    return mismatch === 0;
  }
  let mismatch = 0;
  for (let i = 0; i < a.length; i += 1) mismatch |= a[i] ^ b[i];
  return mismatch === 0;
}

/** Verify a password against a stored `pbkdf2$…` string. */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parsed = parseStoredHash(stored);
  if (!parsed) return false;
  const candidate = await pbkdf2(parsed.salt, password);
  return constantTimeEqual(new Uint8Array(candidate), parsed.hash);
}

export function nowIso(): string {
  return new Date().toISOString();
}

/** Sliding window: 30 days from now (ADR-015). */
export function sessionExpiryIso(now = Date.now()): string {
  return new Date(now + SESSION_TTL_SECONDS * 1000).toISOString();
}

export interface SessionCreated {
  sessionId: string;
  expiresAt: string;
}

/** Create a fresh session row and return its id + expiry. */
export async function issueSession(
  db: D1Database,
  userId: string,
): Promise<SessionCreated> {
  const sessionId = crypto.randomUUID();
  const createdAt = nowIso();
  const expiresAt = sessionExpiryIso();
  await createSession(db, {
    id: sessionId,
    userId,
    createdAt,
    expiresAt,
  });
  return { sessionId, expiresAt };
}

export interface ResolvedSession {
  userId: string;
  /** Optional: caller may issue a refreshed cookie for sliding renewal. */
  renewedAt?: string;
}

/**
 * Resolve a session id to a userId, applying 30-day sliding renewal on activity.
 * Returns null if missing, malformed, or expired.
 */
export async function resolveSession(
  db: D1Database,
  sessionId: string | null | undefined,
): Promise<ResolvedSession | null> {
  if (!sessionId) return null;
  const row = await getSession(db, sessionId);
  if (!row) return null;
  if (new Date(row.expires_at).getTime() <= Date.now()) return null;
  return { userId: row.user_id, renewedAt: nowIso() };
}

export async function logout(db: D1Database, sessionId: string | null | undefined): Promise<void> {
  if (!sessionId) return;
  await deleteSession(db, sessionId);
}

/** Parse the `todo_session` cookie out of a Cookie header. */
export function readSessionCookie(cookieHeader: string | null | undefined): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k === SESSION_COOKIE) return decodeURIComponent(rest.join('='));
  }
  return null;
}

/** Build the Set-Cookie value for the session cookie (ADR-015). */
export function buildSessionCookie(sessionId: string, maxAge = SESSION_TTL_SECONDS): string {
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(sessionId)}`,
    'Path=/',
    'HttpOnly',
    'Secure',
    'SameSite=Lax',
    `Max-Age=${maxAge}`,
  ];
  return parts.join('; ');
}

/** Set-Cookie header that clears the session cookie (logout). */
export function clearSessionCookie(): string {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

/**
 * Authenticate by email + password. Returns the user id on success, or null on any
 * failure (wrong email, wrong password, malformed hash) — identical message either
 * way (no leakage, §4.10).
 */
export async function authenticate(
  db: D1Database,
  email: string,
  password: string,
): Promise<string | null> {
  const user = await getUserByEmail(db, email);
  if (!user) {
    // Do meaningless PBKDF2 work to keep response time roughly equal to the
    // happy path (mitigate user-enumeration timing).
    await verifyPassword(password, 'pbkdf2$100000$AAAAAAAAAAAAAAAAAAAAAAA=$' + '0'.repeat(44));
    return null;
  }
  const ok = await verifyPassword(password, user.password_hash);
  return ok ? user.id : null;
}
