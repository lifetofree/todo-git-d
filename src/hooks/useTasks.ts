/**
 * useTasks — local store + SyncEngine orchestration (§4.1–4.9, ADR-016/017).
 *
 * Reads/writes localStorage immediately (instant UI) and enqueues outbox ops.
 * Drains the outbox: on boot, debounced 1.5s after each mutation, on `online`,
 * and via manual `syncNow`. Tracks pending count + sync status for the footer.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { MAX_TEXT, type Task } from '../lib/taskShape';
import { uuid } from '../lib/uuid';
import {
  loadOutbox,
  loadTasks,
  saveOutbox,
  saveTasks,
  type OutboxOp,
} from '../lib/storage';
import {
  SyncAuthError,
  compactOutbox,
  pushPull,
  resetSyncState,
} from '../lib/sync';
import { useOnlineStatus } from './useOnlineStatus';

const SYNC_DEBOUNCE_MS = 1500;

function nowIso(): string {
  return new Date().toISOString();
}

/** Append an op, then compact so the outbox never grows unbounded. */
function enqueue(ops: OutboxOp[], op: OutboxOp): OutboxOp[] {
  return compactOutbox([...ops, op]);
}

export type SyncStatus = 'online' | 'offline' | 'syncing' | 'pending';

export interface UseTasks {
  tasks: Task[];
  outboxCount: number;
  syncStatus: SyncStatus;
  addTask: (text: string) => void;
  toggleTask: (id: string) => void;
  editTask: (id: string, text: string) => void;
  deleteTask: (id: string) => void;
  clearCompleted: () => void;
  syncNow: () => Promise<void>;
  /** Reset local state + sync cursor on logout. */
  reset: () => void;
}

export function useTasks(onAuthLost: () => void): UseTasks {
  const [tasks, setTasks] = useState<Task[]>(() => loadTasks());
  const [outbox, setOutbox] = useState<OutboxOp[]>(() => loadOutbox());
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('online');
  const online = useOnlineStatus();

  // Refs so the sync loop always sees the latest values without re-subscribing.
  const outboxRef = useRef(outbox);
  const syncingRef = useRef(false);
  const onAuthLostRef = useRef(onAuthLost);
  useEffect(() => {
    outboxRef.current = outbox;
  }, [outbox]);
  useEffect(() => {
    onAuthLostRef.current = onAuthLost;
  }, [onAuthLost]);

  // Reflect connectivity into the status when idle.
  useEffect(() => {
    setSyncStatus((prev) => {
      if (prev === 'syncing') return prev;
      return online ? (outboxRef.current.length > 0 ? 'pending' : 'online') : 'offline';
    });
  }, [online]);

  const persist = useCallback((nextTasks: Task[], nextOutbox: OutboxOp[]) => {
    saveTasks(nextTasks);
    saveOutbox(nextOutbox);
  }, []);

  /** Drain outbox + pull server changes. Idempotent + reentrancy-guarded. */
  const syncNow = useCallback(async () => {
    if (syncingRef.current) return;
    if (!navigator.onLine) {
      setSyncStatus(outboxRef.current.length > 0 ? 'pending' : 'offline');
      return;
    }
    syncingRef.current = true;
    setSyncStatus('syncing');
    try {
      await pushPull();
      // Reload post-sync state — pushPull wrote to localStorage.
      const merged = loadTasks();
      const remaining = loadOutbox();
      setTasks(merged);
      setOutbox(remaining);
      setSyncStatus(remaining.length > 0 ? 'pending' : 'online');
    } catch (e) {
      if (e instanceof SyncAuthError) {
        onAuthLostRef.current();
        return;
      }
      // Network/5xx: leave outbox intact; retry on next trigger (§4.11).
      setSyncStatus(outboxRef.current.length > 0 ? 'pending' : 'online');
    } finally {
      syncingRef.current = false;
    }
  }, []);

  // Boot sync: drain + bootstrap once after the first render.
  useEffect(() => {
    void syncNow();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Debounced drain after every outbox change while online.
  useEffect(() => {
    if (outbox.length === 0) return;
    if (!online) return;
    const t = setTimeout(() => void syncNow(), SYNC_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [outbox, online, syncNow]);

  // Drain on reconnect.
  useEffect(() => {
    if (!online) return;
    if (outbox.length === 0) return;
    void syncNow();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online]);

  const mutate = useCallback(
    (fn: (list: Task[]) => { tasks: Task[]; ops: OutboxOp[] }) => {
      setTasks((prev) => {
        const { tasks: nextTasks, ops } = fn(prev);
        setOutbox((prevOps) => {
          let nextOps = ops.reduce(enqueue, prevOps);
          nextOps = compactOutbox(nextOps);
          persist(nextTasks, nextOps);
          return nextOps;
        });
        return nextTasks;
      });
    },
    [persist],
  );

  const addTask = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (trimmed.length === 0 || trimmed.length > MAX_TEXT) return;
      const ts = nowIso();
      const task: Task = {
        id: uuid(),
        text: trimmed,
        completed: false,
        createdAt: ts,
        updatedAt: ts,
      };
      mutate((list) => ({ tasks: [...list, task], ops: [{ kind: 'upsert', task }] }));
    },
    [mutate],
  );

  const toggleTask = useCallback(
    (id: string) => {
      mutate((list) => {
        const target = list.find((t) => t.id === id);
        if (!target) return { tasks: list, ops: [] };
        const updated: Task = {
          ...target,
          completed: !target.completed,
          updatedAt: nowIso(),
        };
        return {
          tasks: list.map((t) => (t.id === id ? updated : t)),
          ops: [{ kind: 'upsert', task: updated }],
        };
      });
    },
    [mutate],
  );

  const editTask = useCallback(
    (id: string, text: string) => {
      const trimmed = text.trim();
      mutate((list) => {
        const target = list.find((t) => t.id === id);
        if (!target) return { tasks: list, ops: [] };
        // No-op: empty trimmed text reverts (cancel). Unchanged value is a no-op (§4.3).
        if (trimmed.length === 0 || trimmed === target.text) return { tasks: list, ops: [] };
        const updated: Task = { ...target, text: trimmed, updatedAt: nowIso() };
        return {
          tasks: list.map((t) => (t.id === id ? updated : t)),
          ops: [{ kind: 'upsert', task: updated }],
        };
      });
    },
    [mutate],
  );

  const deleteTask = useCallback(
    (id: string) => {
      mutate((list) => {
        const target = list.find((t) => t.id === id);
        if (!target) return { tasks: list, ops: [] };
        return {
          tasks: list.filter((t) => t.id !== id),
          ops: [{ kind: 'delete', taskId: id, updatedAt: nowIso() }],
        };
      });
    },
    [mutate],
  );

  const clearCompleted = useCallback(() => {
    mutate((list) => {
      const completed = list.filter((t) => t.completed);
      if (completed.length === 0) return { tasks: list, ops: [] };
      const ts = nowIso();
      return {
        tasks: list.filter((t) => !t.completed),
        ops: completed.map((t) => ({ kind: 'delete' as const, taskId: t.id, updatedAt: ts })),
      };
    });
  }, [mutate]);

  const reset = useCallback(() => {
    resetSyncState();
    setTasks([]);
    setOutbox([]);
  }, []);

  return {
    tasks,
    outboxCount: outbox.length,
    syncStatus,
    addTask,
    toggleTask,
    editTask,
    deleteTask,
    clearCompleted,
    syncNow,
    reset,
  };
}
