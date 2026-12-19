/**
 * Theme model: pure helpers that map the stored settings (`theme`, `einkMode`)
 * to the user-facing choice (Light | Dark | E-ink) and to the classes on <html>.
 */

export type ThemeSetting = 'system' | 'light' | 'dark';
export type ThemeChoice = 'light' | 'dark' | 'eink';

export interface ThemeState {
  theme: ThemeSetting;
  einkMode: boolean;
}

export interface ThemeClasses {
  dark: boolean;
  eink: boolean;
}

export const FALLBACK_CANVAS = { light: '#F5F4F1', dark: '#0F0E0E' } as const;

/**
 * Classes for <html>. E-ink stays light unless `theme` is explicitly 'dark'
 * (an e-ink panel must not flip with the OS preference).
 */
export function resolveThemeClasses(state: ThemeState, systemPrefersDark: boolean): ThemeClasses {
  if (state.einkMode) {
    return { dark: state.theme === 'dark', eink: true };
  }
  if (state.theme === 'system') {
    return { dark: systemPrefersDark, eink: false };
  }
  return { dark: state.theme === 'dark', eink: false };
}

/** The single choice shown in the UI. */
export function themeChoice(state: ThemeState, systemPrefersDark = false): ThemeChoice {
  if (state.einkMode) return 'eink';
  return resolveThemeClasses(state, systemPrefersDark).dark ? 'dark' : 'light';
}

/**
 * Settings patch for picking a choice. E-ink leaves `theme` untouched so that
 * switching back restores it. Picking light or dark is explicit, so it turns
 * follow-system off; only the switch turns it back on.
 */
export function applyChoice(choice: ThemeChoice): Partial<ThemeState> {
  if (choice === 'eink') return { einkMode: true };
  return { einkMode: false, theme: choice };
}

/** Settings patch for the "Follow the system between light and dark" switch. */
export function setFollowSystem(
  follow: boolean,
  state: ThemeState,
  systemPrefersDark: boolean,
): Partial<ThemeState> {
  if (follow) return { theme: 'system' };
  const dark = state.theme === 'system' ? systemPrefersDark : state.theme === 'dark';
  return { theme: dark ? 'dark' : 'light' };
}
