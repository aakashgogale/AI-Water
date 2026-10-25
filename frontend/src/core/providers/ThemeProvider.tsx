'use client';

import * as React from 'react';
import { usePathname } from 'next/navigation';
import { applyTheme, resolveTheme, themeScopeFor, themeStorageKey, type Theme } from '@/shared/lib/theme';

interface ThemeContextValue {
  /** null until mounted (the server can't know the stored choice). */
  theme: Theme | null;
  setTheme: (theme: Theme) => void;
  toggleTheme: () => void;
}

const ThemeContext = React.createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const scope = themeScopeFor(usePathname() ?? '');
  const [theme, setThemeState] = React.useState<Theme | null>(null);

  // Re-resolve when moving between areas (e.g. /restaurant/login -> /admin/login).
  React.useEffect(() => {
    const next = resolveTheme(scope);
    setThemeState(next);
    applyTheme(next);
  }, [scope]);

  // Follow OS changes until the user picks a theme for this area.
  React.useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => {
      let stored: string | null = null;
      try {
        stored = localStorage.getItem(themeStorageKey(scope));
      } catch {
        // ignore
      }
      if (stored) return;
      const next: Theme = mq.matches ? 'dark' : 'light';
      setThemeState(next);
      applyTheme(next);
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [scope]);

  const setTheme = React.useCallback(
    (next: Theme) => {
      try {
        localStorage.setItem(themeStorageKey(scope), next);
      } catch {
        // ignore: still applies for this visit
      }
      setThemeState(next);
      applyTheme(next);
    },
    [scope]
  );

  const value = React.useMemo<ThemeContextValue>(
    () => ({ theme, setTheme, toggleTheme: () => setTheme(theme === 'dark' ? 'light' : 'dark') }),
    [theme, setTheme]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const ctx = React.useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider');
  return ctx;
}
