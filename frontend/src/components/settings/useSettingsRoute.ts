/**
 * @file useSettingsRoute.ts
 * @description Settings is a section of the shell with routes of its own: `/settings` (the section list on a phone; the first section on the desktop) and `/settings/<section>`. `useSettingsRoute` reads where the router is (settingsModel's `settingsLocation`); `useOpenSettings` is the one way code opens Settings, at a section or at its start, so every opener (the `,` key, the phone's More sheet, the account initial, "More voices…") lands on the same route; `useBackToSettingsList` is the phone page's Back (back to the list when the list opened the page: `markOpenedFromList`).
 * Used by: routes/_app.tsx, DesktopShell, Rail, usePane, PhoneShell, the settings pane and page, NowPlayingPanel.
 */
import { useCallback, useMemo } from 'react';
import { useRouter, useRouterState } from '@tanstack/react-router';
import { settingsLocation, type SettingsLocation, type SettingsSectionId } from './settingsModel';

export function useSettingsRoute(): SettingsLocation {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  return useMemo(() => settingsLocation(pathname), [pathname]);
}

export function useOpenSettings(): (section?: SettingsSectionId) => void {
  const router = useRouter();
  return useCallback(
    (section?: SettingsSectionId) => {
      if (section) void router.navigate({ to: '/settings/$section', params: { section } });
      else void router.navigate({ to: '/settings' });
    },
    [router],
  );
}

/** The page the phone's list opened last (its path), so that page's Back goes back to the list; a reload forgets it. */
let openedFromList: string | null = null;

/** The phone's list calls it as a page is tapped. */
export function markOpenedFromList(path: string): void {
  openedFromList = path;
}

/** The phone page's Back: back to the list it came from, else to the list in its place (a link or a reload landed on the page). */
export function useBackToSettingsList(): () => void {
  const router = useRouter();
  return useCallback(() => {
    const here = router.state.location.pathname.replace(/\/+$/, '');
    if (openedFromList === here) {
      openedFromList = null;
      router.history.back();
    } else void router.navigate({ to: '/settings', replace: true });
  }, [router]);
}
