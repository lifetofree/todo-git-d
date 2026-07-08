/**
 * sync engine tests (§9: sync.test.ts).
 * Outbox compaction, LWW merge on pull, pending-op-wins, retry semantics.
 */
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import {
  compactOutbox,
  mergeServerState,
  newestUpdatedAt,
  pushPull,
  SyncAuthError,
} from '../lib/sync';
import { KEYS, saveOutbox, saveTasks } from '../lib/storage';
import type { Task } from '../lib/taskShape';

const task = (
  id: string,
  updatedAt: string,
  extra: Partial<Task> = {},
): Task => ({
  id,
  text: id,
  completed: false,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt,
  ...extra,
});

beforeEach(() => localStorage.clear());

describe('compactOutbox', () => {
  it('keeps the newest upsert for the same task', () => {
    const ops = [
      { kind: 'upsert' as const, task: task('a', '2026-01-01T00:00:00.000Z') },
      { kind: 'upsert' as const, task: task('a', '2026-01-02T00:00:00.000Z') },
    ];
    const out = compactOutbox(ops);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ kind: 'upsert' });
    if (out[0].kind === 'upsert') expect(out[0].task.updatedAt).toBe('2026-01-02T00:00:00.000Z');
  });

  it('a delete supersedes a prior upsert for the same task', () => {
    const ops = [
      { kind: 'upsert' as const, task: task('a', '2026-01-01T00:00:00.000Z') },
      { kind: 'delete' as const, taskId: 'a', updatedAt: '2026-01-02T00:00:00.000Z' },
    ];
    const out = compactOutbox(ops);
    expect(out).toEqual([{ kind: 'delete', taskId: 'a', updatedAt: '2026-01-02T00:00:00.000Z' }]);
  });

  it('keeps unrelated ops separate', () => {
    const ops = [
      { kind: 'upsert' as const, task: task('a', '2026-01-01T00:00:00.000Z') },
      { kind: 'upsert' as const, task: task('b', '2026-01-01T00:00:00.000Z') },
    ];
    expect(compactOutbox(ops)).toHaveLength(2);
  });
});

describe('mergeServerState (LWW on pull)', () => {
  it('overwrites local when server is newer', () => {
    const local = [task('a', '2026-01-01T00:00:00.000Z', { text: 'old' })];
    const server = [{ ...task('a', '2026-01-02T00:00:00.000Z'), text: 'new' }];
    const merged = mergeServerState(local, server, [], []);
    expect(merged.find((t) => t.id === 'a')?.text).toBe('new');
  });

  it('keeps local when local is newer', () => {
    const local = [task('a', '2026-01-03T00:00:00.000Z', { text: 'local' })];
    const server = [{ ...task('a', '2026-01-01T00:00:00.000Z'), text: 'server' }];
    const merged = mergeServerState(local, server, [], []);
    expect(merged.find((t) => t.id === 'a')?.text).toBe('local');
  });

  it('preserves a local task whose pending outbox op is newer than the server', () => {
    const local = [task('a', '2026-01-01T00:00:00.000Z', { text: 'local-old' })];
    const server = [{ ...task('a', '2026-01-05T00:00:00.000Z'), text: 'server-new' }];
    const outbox = [{ kind: 'upsert' as const, task: task('a', '2026-01-10T00:00:00.000Z', { text: 'pending' }) }];
    const merged = mergeServerState(local, server, [], outbox);
    expect(merged.find((t) => t.id === 'a')?.text).toBe('local-old'); // not overwritten
  });

  it('removes a deleted id unless a pending outbox op still references it', () => {
    const local = [task('a', '2026-01-01T00:00:00.000Z')];
    const merged = mergeServerState(local, [], ['a'], []);
    expect(merged).toHaveLength(0);
  });

  it('keeps a deleted id when a pending op still references it', () => {
    const local = [task('a', '2026-01-01T00:00:00.000Z')];
    const outbox = [{ kind: 'upsert' as const, task: task('a', '2026-01-02T00:00:00.000Z') }];
    const merged = mergeServerState(local, [], ['a'], outbox);
    expect(merged.map((t) => t.id)).toContain('a');
  });
});

describe('newestUpdatedAt', () => {
  it('returns null when empty', () => {
    expect(newestUpdatedAt([], [])).toBeNull();
  });
  it('picks the newest across tasks and outbox', () => {
    const tasks = [task('a', '2026-01-02T00:00:00.000Z')];
    const ops = [{ kind: 'delete' as const, taskId: 'b', updatedAt: '2026-01-05T00:00:00.000Z' }];
    expect(newestUpdatedAt(tasks, ops)).toBe('2026-01-05T00:00:00.000Z');
  });
});

describe('pushPull (network)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('acks and removes pushed ops from the outbox, persists serverState', async () => {
    saveTasks([task('a', '2026-01-01T00:00:00.000Z')]);
    saveOutbox([{ kind: 'upsert', task: task('b', '2026-01-02T00:00:00.000Z') }]);

    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              acks: ['b'],
              serverState: [{ ...task('c', '2026-01-03T00:00:00.000Z') }],
              deletedIds: [],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
      ),
    );

    const res = await pushPull();
    expect(res.acks).toEqual(['b']);
    // Outbox drained.
    expect(JSON.parse(localStorage.getItem(KEYS.outbox) ?? '[]')).toEqual([]);
    // Server task merged in.
    const stored = JSON.parse(localStorage.getItem(KEYS.tasks) ?? '[]') as Task[];
    expect(stored.map((t) => t.id).sort()).toEqual(['a', 'c']);
  });

  it('throws SyncAuthError on 401 (caller logs out)', async () => {
    saveOutbox([{ kind: 'delete', taskId: 'x', updatedAt: '2026-01-01T00:00:00.000Z' }]);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"error":"unauthorized"}', { status: 401 })));
    await expect(pushPull()).rejects.toBeInstanceOf(SyncAuthError);
    // Outbox left intact for retry-on-next-trigger semantics.
    expect(JSON.parse(localStorage.getItem(KEYS.outbox) ?? '[]')).toHaveLength(1);
  });

  it('leaves the outbox intact on 5xx (retry later)', async () => {
    saveOutbox([{ kind: 'delete', taskId: 'x', updatedAt: '2026-01-01T00:00:00.000Z' }]);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 503 })));
    await expect(pushPull()).rejects.toThrow(/sync_failed_503/);
    expect(JSON.parse(localStorage.getItem(KEYS.outbox) ?? '[]')).toHaveLength(1);
  });
});
