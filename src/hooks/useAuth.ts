/**
 * useAuth — session state + signup/login/logout (§4.10).
 * On boot, calls GET /auth/me to resolve the initial screen and caches the user
 * in localStorage for instant display before the network resolves.
 */
import { useCallback, useEffect, useState } from 'react';
import * as authApi from '../lib/auth';
import type { PublicUser } from '../lib/auth';
import { clearUserData, loadSession, saveSession } from '../lib/storage';

export type AuthStatus = 'checking' | 'authenticated' | 'unauthenticated';

export interface UseAuth {
  status: AuthStatus;
  user: PublicUser | null;
  signup: (email: string, password: string) => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  /** Surface auth errors (e.g. invalid_credentials, email_taken) to the UI. */
  lastError: string | null;
  clearError: () => void;
}

export function useAuth(): UseAuth {
  // Optimistic display cache: if we have a stored session, render the app shell
  // immediately while /auth/me confirms. Falls back to unauthenticated on 401.
  const cached = loadSession();
  const [user, setUser] = useState<PublicUser | null>(() =>
    cached ? { id: cached.userId, email: cached.email } : null,
  );
  const [status, setStatus] = useState<AuthStatus>(() => (cached ? 'checking' : 'unauthenticated'));
  const [lastError, setLastError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    authApi
      .me()
      .then((u) => {
        if (cancelled) return;
        if (u) {
          setUser(u);
          saveSession({ userId: u.id, email: u.email });
          setStatus('authenticated');
        } else {
          setUser(null);
          setStatus('unauthenticated');
        }
      })
      .catch(() => {
        if (cancelled) return;
        setUser(null);
        setStatus('unauthenticated');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const signup = useCallback(async (email: string, password: string) => {
    setLastError(null);
    try {
      const u = await authApi.signup(email, password);
      setUser(u);
      saveSession({ userId: u.id, email: u.email });
      setStatus('authenticated');
    } catch (e) {
      const code = e instanceof authApi.AuthError ? e.code : 'request_failed';
      setLastError(code);
      throw e;
    }
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    setLastError(null);
    try {
      const u = await authApi.login(email, password);
      setUser(u);
      saveSession({ userId: u.id, email: u.email });
      setStatus('authenticated');
    } catch (e) {
      const code = e instanceof authApi.AuthError ? e.code : 'request_failed';
      setLastError(code);
      throw e;
    }
  }, []);

  const logout = useCallback(async () => {
    await authApi.logout();
    clearUserData();
    setUser(null);
    setStatus('unauthenticated');
  }, []);

  const clearError = useCallback(() => setLastError(null), []);

  return { status, user, signup, login, logout, lastError, clearError };
}
