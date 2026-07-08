/**
 * useTheme — three-state theme toggle (§4.6, ADR-007).
 * Cycles `system → light → dark → system`, persists under `todo-r:v1:theme`,
 * and toggles the `dark` class on <html>. When set to `system`, re-evaluates on
 * `prefers-color-scheme` changes via a matchMedia listener.
 */
import { useCallback, useEffect, useState } from 'react';
import { loadTheme, saveTheme, type Theme } from '../lib/storage';

function systemPrefersDark(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-color-scheme: dark)').matches === true
  );
}

function resolveDark(theme: Theme): boolean {
  if (theme === 'dark') return true;
  if (theme === 'light') return false;
  return systemPrefersDark();
}

function applyDark(isDark: boolean): void {
  if (typeof document === 'undefined') return;
  document.documentElement.classList.toggle('dark', isDark);
}

export function useTheme() {
  const [theme, setTheme] = useState<Theme>(() => loadTheme());

  // Apply immediately + re-apply when theme changes.
  useEffect(() => {
    applyDark(resolveDark(theme));
    saveTheme(theme);
  }, [theme]);

  // When in `system` mode, track OS preference changes (§4.6).
  useEffect(() => {
    if (theme !== 'system') return;
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mql = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = () => applyDark(resolveDark('system'));
    mql.addEventListener('change', handler);
    return () => mql.removeEventListener('change', handler);
  }, [theme]);

  const cycle = useCallback(() => {
    setTheme((prev) => (prev === 'system' ? 'light' : prev === 'light' ? 'dark' : 'system'));
  }, []);

  const nextLabel: Record<Theme, string> = {
    system: 'light',
    light: 'dark',
    dark: 'system',
  };

  return { theme, cycle, nextTheme: nextLabel[theme] };
}
