/**
 * Server-side auth + validation tests (§9: auth.test.ts).
 * Hashing round-trips, constant-time compare, validation rules, sync normalization.
 *
 * These exercise the pure functions under functions/_lib without a real D1.
 */
import { describe, expect, it } from 'vitest';
import {
  constantTimeEqual,
  hashPassword,
  parseStoredHash,
  verifyPassword,
} from '../../functions/_lib/auth';
import {
  isValidEmail,
  isValidPassword,
  isValidSyncBody,
  isValidTaskDTO,
  isValidTaskText,
} from '../../functions/_lib/validation';
import { compactPushes, normalizePush } from '../../functions/_lib/sync';

describe('PBKDF2 hashing', () => {
  it('hashPassword produces a parseable pbkdf2$… string', async () => {
    const stored = await hashPassword('correct horse');
    expect(stored.startsWith('pbkdf2$100000$')).toBe(true);
    expect(parseStoredHash(stored)).not.toBeNull();
  });

  it('verifyPassword round-trips (accepts correct, rejects wrong)', async () => {
    const stored = await hashPassword('s3cret-pw');
    expect(await verifyPassword('s3cret-pw', stored)).toBe(true);
    expect(await verifyPassword('wrong', stored)).toBe(false);
  });

  it('verifyPassword rejects a malformed stored hash', async () => {
    expect(await verifyPassword('x', 'not-a-hash')).toBe(false);
  });
});

describe('constantTimeEqual', () => {
  it('matches identical arrays', () => {
    expect(constantTimeEqual(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2, 3]))).toBe(true);
  });
  it('rejects different arrays', () => {
    expect(constantTimeEqual(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2, 4]))).toBe(false);
  });
  it('handles different lengths without throwing', () => {
    expect(constantTimeEqual(new Uint8Array([1, 2]), new Uint8Array([1, 2, 3]))).toBe(false);
  });
});

describe('validation', () => {
  it.each(['a@b.co', 'user.name+tag@example.co.uk'])('accepts plausible email %s', (e) => {
    expect(isValidEmail(e)).toBe(true);
  });
  it.each(['plain', 'a@', '@b.co', 'a b@c.co'])('rejects bad email %s', (e) => {
    expect(isValidEmail(e)).toBe(false);
  });

  it('password >= 8 chars accepted', () => {
    expect(isValidPassword('12345678')).toBe(true);
    expect(isValidPassword('1234567')).toBe(false);
  });

  it('task text: 1..500 chars', () => {
    expect(isValidTaskText('x')).toBe(true);
    expect(isValidTaskText('')).toBe(false);
    expect(isValidTaskText('x'.repeat(501))).toBe(false);
  });

  it('isValidTaskDTO accepts a full task', () => {
    expect(
      isValidTaskDTO({
        id: 'a',
        text: 'hi',
        completed: true,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      }),
    ).toBe(true);
  });

  it('isValidTaskDTO rejects when completed is not boolean', () => {
    expect(
      isValidTaskDTO({
        id: 'a',
        text: 'hi',
        completed: 1,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      }),
    ).toBe(false);
  });

  it('isValidSyncBody accepts a minimal body', () => {
    expect(isValidSyncBody({ pushes: [] })).toBe(true);
    expect(isValidSyncBody({ pushes: [], pullSince: null })).toBe(true);
  });

  it('isValidSyncBody rejects missing pushes', () => {
    expect(isValidSyncBody({})).toBe(false);
    expect(isValidSyncBody({ pushes: 'no' })).toBe(false);
  });
});

describe('normalizePush', () => {
  const goodTask = {
    id: 'a',
    text: 'hi',
    completed: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };

  it('accepts a valid upsert', () => {
    expect(normalizePush({ kind: 'upsert', task: goodTask })?.kind).toBe('upsert');
  });

  it('accepts a valid delete', () => {
    const op = normalizePush({ kind: 'delete', taskId: 'a', updatedAt: '2026-01-02T00:00:00.000Z' });
    expect(op?.kind).toBe('delete');
  });

  it('rejects unknown kinds', () => {
    expect(normalizePush({ kind: 'frobnicate' })).toBeNull();
  });

  it('rejects a delete with missing taskId', () => {
    expect(normalizePush({ kind: 'delete', updatedAt: '2026-01-02T00:00:00.000Z' })).toBeNull();
  });
});

describe('compactPushes', () => {
  it('keeps only the newest op per task', () => {
    const ops = [
      { kind: 'upsert' as const, task: { ...{ id: 'a', text: '1', completed: false, createdAt: '2026', updatedAt: '2026-01-01T00:00:00.000Z' } } },
      { kind: 'upsert' as const, task: { ...{ id: 'a', text: '2', completed: false, createdAt: '2026', updatedAt: '2026-01-02T00:00:00.000Z' } } },
    ];
    const out = compactPushes(ops);
    expect(out).toHaveLength(1);
    if (out[0].kind === 'upsert') expect(out[0].task.text).toBe('2');
  });
});
