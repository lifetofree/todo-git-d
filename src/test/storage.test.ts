/**
 * storage tests (§9: storage.test.ts).
 * Round-trips + corruption fallback (JSON.parse failure → [], per-item drop).
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import {
  KEYS,
  loadTasks,
  saveTasks,
  loadOutbox,
  saveOutbox,
  loadTheme,
  saveTheme,
  loadSession,
  saveSession,
  clearUserData,
  type OutboxOp,
} from '../lib/storage';
import type { Task } from '../lib/taskShape';

const t = (id: string, updatedAt = '2026-01-01T00:00:00.000Z'): Task => ({
  id,
  text: id,
  completed: false,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt,
});

beforeEach(() => localStorage.clear());

describe('loadTasks / saveTasks', () => {
  it('round-trips a valid array', () => {
    saveTasks([t('a'), t('b')]);
    expect(loadTasks()).toHaveLength(2);
  });

  it('returns [] when nothing stored', () => {
    expect(loadTasks()).toEqual([]);
  });

  it('returns [] on JSON.parse failure and does not overwrite the stored value', () => {
    localStorage.setItem(KEYS.tasks, '{not json');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(loadTasks()).toEqual([]);
    expect(warn).toHaveBeenCalled();
    // Stored value is untouched.
    expect(localStorage.getItem(KEYS.tasks)).toBe('{not json');
  });

  it('returns [] when payload is not an array', () => {
    localStorage.setItem(KEYS.tasks, JSON.stringify({ oops: true }));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(loadTasks()).toEqual([]);
  });

  it('drops malformed items and keeps the rest', () => {
    const payload = [
      t('good'),
      { id: 'bad', text: '', completed: false, createdAt: 'x', updatedAt: 'x' },
      { id: 'alsobad', text: 'y', completed: 'no', createdAt: '2026', updatedAt: '2026' },
    ];
    localStorage.setItem(KEYS.tasks, JSON.stringify(payload));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const result = loadTasks();
    expect(result.map((x) => x.id)).toEqual(['good']);
  });
});

describe('loadOutbox / saveOutbox', () => {
  it('round-trips ops', () => {
    const ops: OutboxOp[] = [
      { kind: 'upsert', task: t('a') },
      { kind: 'delete', taskId: 'b', updatedAt: '2026-01-02T00:00:00.000Z' },
    ];
    saveOutbox(ops);
    expect(loadOutbox()).toEqual(ops);
  });

  it('returns [] on garbage', () => {
    localStorage.setItem(KEYS.outbox, 'not json');
    expect(loadOutbox()).toEqual([]);
  });
});

describe('theme round-trip', () => {
  it.each(['light', 'dark', 'system'] as const)('round-trips %s', (theme) => {
    saveTheme(theme);
    expect(loadTheme()).toBe(theme);
  });

  it('defaults to system', () => {
    expect(loadTheme()).toBe('system');
  });
});

describe('session round-trip', () => {
  it('round-trips', () => {
    saveSession({ userId: 'u1', email: 'a@b.co' });
    expect(loadSession()).toEqual({ userId: 'u1', email: 'a@b.co' });
  });

  it('returns null on garbage', () => {
    localStorage.setItem(KEYS.session, 'xxx');
    expect(loadSession()).toBeNull();
  });
});

describe('clearUserData', () => {
  it('removes tasks, outbox, session (keeps theme)', () => {
    saveTasks([t('a')]);
    saveOutbox([{ kind: 'delete', taskId: 'x', updatedAt: '2026' }]);
    saveSession({ userId: 'u', email: 'a@b.co' });
    saveTheme('dark');
    clearUserData();
    expect(localStorage.getItem(KEYS.tasks)).toBeNull();
    expect(localStorage.getItem(KEYS.outbox)).toBeNull();
    expect(localStorage.getItem(KEYS.session)).toBeNull();
    expect(localStorage.getItem(KEYS.theme)).toBe('dark');
  });
});
