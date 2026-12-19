/**
 * ThemeInitializer Component
 * Syncs theme settings from the Zustand store to <html> (`dark`, `theme-eink`)
 * and to <meta name="theme-color">.
 */

import { useEffect } from 'react';
import { useSettingsStore } from '@/stores/settings';
import { FALLBACK_CANVAS, resolveThemeClasses } from '@/lib/theme';

const syncThemeColor = () => {
  const root = document.documentElement;
  const canvas = window.getComputedStyle(root).getPropertyValue('--canvas').trim();
  const fallback = root.classList.contains('dark') ? FALLBACK_CANVAS.dark : FALLBACK_CANVAS.light;
  const themeColor = canvas || fallback;

  document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => {
    meta.setAttribute('content', themeColor);
  });
};

export default function ThemeInitializer() {
  const theme = useSettingsStore((s) => s.theme);
  const einkMode = useSettingsStore((s) => s.einkMode);

  useEffect(() => {
    const root = document.documentElement;
    const apply = (systemPrefersDark: boolean) => {
      const classes = resolveThemeClasses({ theme, einkMode }, systemPrefersDark);
      root.classList.toggle('dark', classes.dark);
      root.classList.toggle('theme-eink', classes.eink);
      syncThemeColor();
    };

    if (theme !== 'system') {
      apply(false);
      return;
    }

    // system: follow prefers-color-scheme
    const mql = window.matchMedia('(prefers-color-scheme: dark)');
    apply(mql.matches);
    const handler = (e: MediaQueryListEvent) => apply(e.matches);
    mql.addEventListener?.('change', handler);
    return () => mql.removeEventListener?.('change', handler);
  }, [theme, einkMode]);

  return null;
}
