/**
 * taskShape validator tests (§9: taskShape.test.ts).
 * Covers malformed records incl. missing/wrong-typed updatedAt.
 */
import { describe, expect, it } from 'vitest';
import { isValidTask, MAX_TEXT } from '../lib/taskShape';

const valid = {
  id: 'abc',
  text: 'hello',
  completed: false,
  createdAt: '2026-07-06T00:00:00.000Z',
  updatedAt: '2026-07-06T00:00:00.000Z',
};

describe('isValidTask', () => {
  it('accepts a well-formed task', () => {
    expect(isValidTask(valid)).toBe(true);
  });

  it('rejects non-objects', () => {
    expect(isValidTask(null)).toBe(false);
    expect(isValidTask('x')).toBe(false);
    expect(isValidTask(42)).toBe(false);
  });

  it.each([
    ['id', { ...valid, id: '' }],
    ['id wrong type', { ...valid, id: 5 }],
    ['text empty', { ...valid, text: '' }],
    ['text too long', { ...valid, text: 'x'.repeat(MAX_TEXT + 1) }],
    ['completed wrong type', { ...valid, completed: 1 }],
    ['createdAt missing', { ...valid, createdAt: undefined }],
    ['createdAt bad', { ...valid, createdAt: 'not-a-date' }],
    ['updatedAt missing', { ...valid, updatedAt: undefined }],
    ['updatedAt wrong type', { ...valid, updatedAt: 12345 }],
    ['updatedAt bad', { ...valid, updatedAt: 'yesterday' }],
  ])('rejects malformed: %s', (_label, bad) => {
    expect(isValidTask(bad)).toBe(false);
  });
});
