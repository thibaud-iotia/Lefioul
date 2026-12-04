import { useEffect, useSyncExternalStore } from 'react';
import type { ThemePreference } from '../../domain/user';
import { usePreferences } from '../preferences/usePreferences';

const query = '(prefers-color-scheme: dark)';

function subscribe(cb: () => void) {
  const mql = window.matchMedia?.(query);
  mql?.addEventListener('change', cb);
  return () => mql?.removeEventListener('change', cb);
}
const getSystemDark = () => window.matchMedia?.(query).matches ?? false;

export function useSystemDark(): boolean {
  return useSyncExternalStore(subscribe, getSystemDark, () => false);
}

export function resolveTheme(pref: ThemePreference, systemDark: boolean): 'light' | 'dark' {
  return pref === 'system' ? (systemDark ? 'dark' : 'light') : pref;
}

export function useResolvedTheme(): 'light' | 'dark' {
  const { prefs } = usePreferences();
  return resolveTheme(prefs.theme, useSystemDark());
}

/** Applies the theme class on <html> (DS uses `.theme-dark`) and the iOS status-bar color. */
export function ThemeController() {
  const theme = useResolvedTheme();
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('theme-dark', theme === 'dark');
    root.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#08080C' : '#F7F7FB');
  }, [theme]);
  return null;
}
