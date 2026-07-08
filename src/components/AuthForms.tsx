/**
 * Login + Signup — auth screens rendered in place of the todo UI when
 * unauthenticated (§6). Minimal email/password forms + a link to switch.
 * Same indigo/slate identity as the main app (ADR-012).
 */
import { useState } from 'react';
import { AuthError } from '../lib/auth';

interface AuthProps {
  onSubmit: (email: string, password: string) => Promise<void>;
  onSwitch: () => void;
  submitLabel: string;
  switchLabel: string;
  switchHint: string;
  lastError: string | null;
}

const ERROR_COPY: Record<string, string> = {
  invalid_credentials: 'Wrong email or password.',
  email_taken: 'That email is already registered.',
  invalid_input: 'Email or password is invalid.',
  request_failed: 'Something went wrong. Please try again.',
};

function AuthForm({ onSubmit, onSwitch, submitLabel, switchLabel, switchHint, lastError }: AuthProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onSubmit(email.trim().toLowerCase(), password);
    } catch (err) {
      const code = err instanceof AuthError ? err.code : 'request_failed';
      setError(ERROR_COPY[code] ?? ERROR_COPY.request_failed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto flex min-h-screen max-w-sm flex-col justify-center px-4 py-8">
      <h1 className="mb-6 text-center text-2xl font-semibold text-slate-900 dark:text-slate-100">
        Todo-R
      </h1>
      <form
        onSubmit={handleSubmit}
        className="space-y-4 rounded-lg border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-950"
      >
        <div className="space-y-1">
          <label htmlFor="email" className="block text-sm font-medium text-slate-700 dark:text-slate-300">
            Email
          </label>
          <input
            id="email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            required
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
        </div>
        <div className="space-y-1">
          <label htmlFor="password" className="block text-sm font-medium text-slate-700 dark:text-slate-300">
            Password
          </label>
          <input
            id="password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={submitLabel === 'Log in' ? 'current-password' : 'new-password'}
            required
            minLength={8}
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
        </div>

        {(error ?? lastError) && (
          <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">
            {error ?? (ERROR_COPY[lastError ?? ''] ?? lastError)}
          </p>
        )}

        <button
          type="submit"
          disabled={busy}
          className="w-full rounded-md bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/50 disabled:opacity-60 dark:bg-indigo-500 dark:hover:bg-indigo-400"
        >
          {busy ? '…' : submitLabel}
        </button>
      </form>

      <p className="mt-4 text-center text-sm text-slate-500 dark:text-slate-400">
        {switchHint}{' '}
        <button type="button" onClick={onSwitch} className="font-medium text-indigo-600 hover:underline dark:text-indigo-400">
          {switchLabel}
        </button>
      </p>
    </div>
  );
}

export function Login(props: Omit<AuthProps, 'submitLabel' | 'switchLabel' | 'switchHint'>) {
  return (
    <AuthForm
      {...props}
      submitLabel="Log in"
      switchLabel="Create an account"
      switchHint="New here?"
    />
  );
}

export function Signup(props: Omit<AuthProps, 'submitLabel' | 'switchLabel' | 'switchHint'>) {
  return (
    <AuthForm
      {...props}
      submitLabel="Sign up"
      switchLabel="Log in"
      switchHint="Already have an account?"
    />
  );
}
