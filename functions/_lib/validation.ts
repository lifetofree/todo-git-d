/**
 * Input validation (ADR-015, §4.1, §4.3, §4.10).
 * Pure functions — safe to unit-test without a runtime.
 */
import type { TaskDTO } from './types';

const EMAIL_RE = /^[^\s@]+@[^\s@]+$/;
const MAX_TEXT = 500;
const MIN_PASSWORD = 8;

export function isValidEmail(email: unknown): email is string {
  return typeof email === 'string' && EMAIL_RE.test(email);
}

export function isValidPassword(password: unknown): password is string {
  return typeof password === 'string' && password.length >= MIN_PASSWORD;
}

export function isNonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v.length > 0;
}

/** Validate a task text payload: must be a non-empty string ≤ 500 chars. */
export function isValidTaskText(text: unknown): text is string {
  return typeof text === 'string' && text.length > 0 && text.length <= MAX_TEXT;
}

/** Validate an ISO-8601-ish timestamp string. Permissive: must parse as a Date. */
export function isValidTimestamp(v: unknown): v is string {
  if (typeof v !== 'string' || v.length === 0) return false;
  const t = Date.parse(v);
  return !Number.isNaN(t);
}

/**
 * Validate a TaskDTO coming from an untrusted client push.
 * Returns the task typed, or null if any field is missing/wrong-typed.
 */
export function isValidTaskDTO(t: unknown): t is TaskDTO {
  if (typeof t !== 'object' || t === null) return false;
  const o = t as Record<string, unknown>;
  return (
    isNonEmptyString(o.id) &&
    isValidTaskText(o.text) &&
    typeof o.completed === 'boolean' &&
    isValidTimestamp(o.createdAt) &&
    isValidTimestamp(o.updatedAt)
  );
}

/** Validate the shape of a `POST /tasks/sync` body. */
export function isValidSyncBody(body: unknown): body is { pushes: unknown[]; pullSince?: string | null } {
  if (typeof body !== 'object' || body === null) return false;
  const o = body as Record<string, unknown>;
  if (!Array.isArray(o.pushes)) return false;
  // pullSince is optional; if present must be a string or null.
  if ('pullSince' in o && o.pullSince != null && typeof o.pullSince !== 'string') return false;
  return true;
}
