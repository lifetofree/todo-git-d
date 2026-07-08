/**
 * crypto.randomUUID wrapper (ADR-003).
 * Thin indirection so tests can stub id generation deterministically.
 */
export function uuid(): string {
  return crypto.randomUUID();
}
