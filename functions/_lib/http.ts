/**
 * Small HTTP response helpers for Pages Functions handlers.
 * Keeps handlers declarative and JSON shape consistent.
 */
import type { SyncResponse, TaskDTO } from './types';

export const json = (body: unknown, init: ResponseInit = {}): Response =>
  new Response(JSON.stringify(body), {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  });

export const ok = (body: unknown): Response => json(body, { status: 200 });

export const created = (body: unknown): Response => json(body, { status: 201 });

export const noContent = (): Response => new Response(null, { status: 204 });

export const badRequest = (error: string): Response => json({ error }, { status: 400 });
export const unauthorized = (error = 'unauthorized'): Response => json({ error }, { status: 401 });
export const conflict = (error: string): Response => json({ error }, { status: 409 });

export type AuthedUser = { id: string; email: string };

export const mePayload = (u: AuthedUser): { user: AuthedUser } => ({ user: u });
export const syncPayload = (s: SyncResponse): SyncResponse => s;
export type { TaskDTO };
