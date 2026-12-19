/**
 * @file SettingsNav.tsx
 * @description The list of Settings' pages, from Frameer's settings kit: "Search settings", then the pages under their kickers (You, Library, Connections and server; People only for admins), each a link to `/settings/<section>` with its plain icon and the open one current. While the search box has text the matching settings replace the pages (settingsSearch.ts); following one clears it, Escape clears it first. The foot names the app's version and its server.
 * `SettingsPane` is the desktop pane (PaneFrame, as every section's pane: title row, Minimise). On a phone the kit's list of cards is the `/settings` screen (SettingsPage), where a tap remembers that the list opened the page so the page's Back goes back to it.
 * Used by: DesktopShell (SettingsPane), SettingsPage (the phone list).
 */
import { PhoneSettingsList, SettingsNav as KitSettingsNav } from '@frameer/settings/nav';
import { PaneFrame } from '@/components/shell/PaneParts';
// Lighthouse's own line drawings, which the kit's rows draw by name.
import '@/icons/lighthouseLine';
import { useIsAdmin } from '@/stores/auth';
import { SETTINGS_LABELS, groupsFor, settingsHref } from './settingsModel';
import { SETTING_ENTRIES } from './settingsSearch';
import { markOpenedFromList } from './useSettingsRoute';
import { APP_VERSION, serverHost } from './serverInfo';
import './settings-page.css';

function useNavProps() {
  const isAdmin = useIsAdmin();
  return { groups: groupsFor(isAdmin), entries: SETTING_ENTRIES, labels: SETTINGS_LABELS, href: settingsHref };
}

/** "Lighthouse 0.6.0 · server at lighthouse.example". */
export function SettingsAbout() {
  return (
    <p className="lh-st-about">
      Lighthouse {APP_VERSION} · server at
      <br />
      <span className="lh-st-mono">{serverHost()}</span>
    </p>
  );
}

/** The desktop pane of Settings: the same frame and title row as every other section's pane, the kit's list inside. */
export function SettingsPane() {
  return (
    <PaneFrame title="Settings" label="Settings sections" footer={<SettingsAbout />}>
      <KitSettingsNav {...useNavProps()} />
    </PaneFrame>
  );
}

/** The phone's `/settings` screen: the kit's search box and the pages as cards of rows. */
export function PhoneSettingsNav() {
  return (
    // A tap on a page remembers that the list opened it, so the page's Back goes back here instead of stacking another list.
    <div
      onClickCapture={(event) => {
        const link = (event.target as HTMLElement).closest('a[href^="/settings/"]');
        if (link) markOpenedFromList(link.getAttribute('href') ?? '');
      }}
    >
      <PhoneSettingsList {...useNavProps()} />
    </div>
  );
}
