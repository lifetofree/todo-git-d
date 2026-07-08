/**
 * Header — app name + theme toggle + Sync now (when outbox non-empty) + logout.
 * Layout per todo-req.md §6 (sticky, mobile-first).
 */
import type { Theme } from '../lib/storage';
import type { SyncStatus } from '../hooks/useTasks';

interface HeaderProps {
  theme: Theme;
  nextTheme: string;
  onCycleTheme: () => void;
  outboxCount: number;
  syncStatus: SyncStatus;
  onSyncNow: () => void;
  onLogout: () => void;
}

const themeIcon: Record<Theme, string> = {
  system: '🖥️',
  light: '☀️',
  dark: '🌙',
};

const themeName: Record<Theme, string> = {
  system: 'system',
  light: 'light',
  dark: 'dark',
};

export function Header({
  theme,
  nextTheme,
  onCycleTheme,
  outboxCount,
  syncStatus,
  onSyncNow,
  onLogout,
}: HeaderProps) {
  const showSync = outboxCount > 0;
  return (
    <header
      className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-slate-200 bg-white/80 px-4 py-3 backdrop-blur dark:border-slate-800 dark:bg-slate-950/80"
      role="banner"
    >
      <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100">Todo-R</h1>

      <div className="flex items-center gap-2">
        {showSync && (
          <button
            type="button"
            onClick={onSyncNow}
            className="rounded-md border border-indigo-300 bg-indigo-50 px-2 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-100 dark:border-indigo-700 dark:bg-indigo-950 dark:text-indigo-300 dark:hover:bg-indigo-900"
            aria-label={`Sync now (${outboxCount} pending)`}
            title={`${outboxCount} pending · ${syncStatus}`}
          >
            Sync now{outboxCount > 0 ? ` (${outboxCount})` : ''}
          </button>
        )}

        <button
          type="button"
          onClick={onCycleTheme}
          className="rounded-md border border-slate-300 bg-white px-2 py-1 text-sm text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          aria-label={`Theme: ${themeName[theme]} (click to switch to ${nextTheme})`}
          title={`Theme: ${themeName[theme]}`}
        >
          <span aria-hidden="true">{themeIcon[theme]}</span>
        </button>

        <button
          type="button"
          onClick={onLogout}
          className="rounded-md border border-slate-300 bg-white px-2 py-1 text-sm text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          aria-label="Log out"
          title="Log out"
        >
          <span aria-hidden="true">⎋</span>
        </button>
      </div>
    </header>
  );
}
