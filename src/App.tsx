/**
 * App — top-level component (ADR-005 amended: hooks + props, no Context).
 *
 * Responsibilities:
 *  - Resolve the auth screen vs. the todo UI via `useAuth`.
 *  - Compose `useTasks` with a 401 → logout hook.
 *  - Sort incomplete-first by createdAt, then completed by createdAt (ADR-008).
 *  - Render the empty-state hint when there are zero tasks (§6).
 */
import { useMemo, useState } from 'react';
import { Footer } from './components/Footer';
import { Header } from './components/Header';
import { Login, Signup } from './components/AuthForms';
import { TaskInput } from './components/TaskInput';
import { TaskRow } from './components/TaskRow';
import { useAuth } from './hooks/useAuth';
import { useTasks } from './hooks/useTasks';
import { useTheme } from './hooks/useTheme';
import type { Task } from './lib/taskShape';

/** Incomplete-first sort by createdAt (ADR-008). Stable across renders. */
function sortTasks(tasks: Task[]): Task[] {
  return [...tasks].sort((a, b) => {
    if (a.completed !== b.completed) return a.completed ? 1 : -1;
    return a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0;
  });
}

type AuthScreen = 'login' | 'signup';

export default function App() {
  const auth = useAuth();
  const { theme, cycle: cycleTheme, nextTheme } = useTheme();
  const [authScreen, setAuthScreen] = useState<AuthScreen>('login');

  // Pass the auth-lost callback so a 401 during sync triggers logout (§4.11).
  const tasks = useTasks(auth.logout);

  // Sort before any early return so hooks stay unconditionally called (Rules of Hooks).
  const sorted = useMemo(() => sortTasks(tasks.tasks), [tasks.tasks]);
  const doneCount = useMemo(() => tasks.tasks.filter((t) => t.completed).length, [tasks.tasks]);

  if (auth.status === 'checking') {
    return (
      <div className="flex min-h-screen items-center justify-center text-slate-500 dark:text-slate-400">
        Loading…
      </div>
    );
  }

  if (auth.status !== 'authenticated') {
    const props = {
      onSubmit: authScreen === 'login' ? auth.login : auth.signup,
      onSwitch: () => setAuthScreen(authScreen === 'login' ? 'signup' : 'login'),
      lastError: auth.lastError,
    };
    return authScreen === 'login' ? <Login {...props} /> : <Signup {...props} />;
  }

  return (
    <div className="mx-auto flex min-h-screen max-w-2xl flex-col bg-slate-50 dark:bg-slate-950">
      <Header
        theme={theme}
        nextTheme={nextTheme}
        onCycleTheme={cycleTheme}
        outboxCount={tasks.outboxCount}
        syncStatus={tasks.syncStatus}
        onSyncNow={() => void tasks.syncNow()}
        onLogout={() => void auth.logout()}
      />

      <main className="flex-1">
        <TaskInput onAdd={tasks.addTask} />

        {sorted.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-slate-500 dark:text-slate-400">
            No tasks yet — type above and press Enter.
          </p>
        ) : (
          <ul role="list" className="divide-y divide-slate-100 dark:divide-slate-800">
            {sorted.map((t) => (
              <TaskRow
                key={t.id}
                task={t}
                onToggle={tasks.toggleTask}
                onEdit={tasks.editTask}
                onDelete={tasks.deleteTask}
              />
            ))}
          </ul>
        )}
      </main>

      <Footer
        total={tasks.tasks.length}
        done={doneCount}
        syncStatus={tasks.syncStatus}
        pendingCount={tasks.outboxCount}
        onClearCompleted={tasks.clearCompleted}
      />
    </div>
  );
}
