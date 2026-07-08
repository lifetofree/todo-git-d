/**
 * Footer — counts + sync status + Clear completed (§4.9, §4.11, §6).
 * - "Clear completed" only renders when at least one task has completed: true.
 * - Counts: "N tasks, M done" with English pluralization.
 */
import type { SyncStatus } from '../hooks/useTasks';

interface FooterProps {
  total: number;
  done: number;
  syncStatus: SyncStatus;
  pendingCount: number;
  onClearCompleted: () => void;
}

function pluralize(n: number, singular: string, plural: string): string {
  return `${n} ${n === 1 ? singular : plural}`;
}

const STATUS_META: Record<SyncStatus, { label: string; dot: string }> = {
  online: { label: 'Online', dot: 'bg-emerald-500' },
  offline: { label: 'Offline', dot: 'bg-slate-400' },
  syncing: { label: 'Syncing…', dot: 'bg-amber-500' },
  pending: { label: 'pending', dot: 'bg-amber-500' }, // label is composed below
};

export function Footer({ total, done, syncStatus, pendingCount, onClearCompleted }: FooterProps) {
  const meta = STATUS_META[syncStatus];
  const statusLabel =
    syncStatus === 'pending' ? `${pendingCount} pending` : meta.label;

  return (
    <footer
      className="flex items-center justify-between gap-3 border-t border-slate-200 px-4 py-3 text-sm text-slate-600 dark:border-slate-800 dark:text-slate-400"
      role="contentinfo"
    >
      <div className="flex items-center gap-2">
        <span>{pluralize(total, 'task', 'tasks')}, {done} done</span>
        <span className="inline-flex items-center gap-1">
          <span aria-hidden="true" className={`inline-block h-2 w-2 rounded-full ${meta.dot}`} />
          {statusLabel}
          <span className="sr-only">sync status: {statusLabel}</span>
        </span>
      </div>

      {done > 0 && (
        <button
          type="button"
          onClick={() => {
            if (window.confirm('Clear all completed tasks?')) onClearCompleted();
          }}
          className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          Clear completed
        </button>
      )}
    </footer>
  );
}
