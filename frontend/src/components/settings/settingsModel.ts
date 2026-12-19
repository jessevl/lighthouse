/**
 * @file settingsModel.ts
 * @description Settings as a section of the shell, as pure data and rules: its pages in three groups a person recognises by what they hold: **You** (Account, Appearance, Reading, Speech), **Library** (Feeds, Listen and Watch, Books, Storage) and **Connections and server** (Server, People, Compass). Each page has its URL slug, name, neutral line icon (the icon tells pages apart, never colour) and the one line it opens with; People is for admins (`only`). Also where a pathname puts you (`/settings` is the page list on a phone, `/settings/<section>` a page). Feeds and Account keep their slugs from before the regrouping, so old links still land; Storage and Server are new. The shape is Frameer's settings kit's (`SettingsGroupDef`); the searchable settings are settingsSearch.ts.
 * The slugs are part of the URL, so links, back and forward, and a reload land on the same page; renaming one breaks links people kept.
 * Used by: the settings routes, useSettingsRoute, SettingsNav, SettingsPage, the rail and the panes.
 */
import { visibleGroups, type SettingsGroupDef, type SettingsPageDef } from '@frameer/settings/model';

export type SettingsSectionId = 'account' | 'appearance' | 'reading' | 'speech' | 'feeds' | 'listen-watch' | 'books' | 'storage' | 'server' | 'people' | 'compass';

/** A page of Settings: the kit's page, with `only: 'admins'` for a page only the owner and admins see (the server enforces the same rule). */
export type SettingsSectionInfo = SettingsPageDef<SettingsSectionId> & { only?: 'admins' };

export const SETTINGS_GROUPS: ReadonlyArray<SettingsGroupDef<SettingsSectionId> & { sections: readonly SettingsSectionInfo[] }> = [
  {
    title: 'You',
    sections: [
      { id: 'account', label: 'Account', description: 'Your name, sign-in and password.', line: 'user' },
      { id: 'appearance', label: 'Appearance', description: 'Theme, e-ink and how lists look, on this device.', line: 'palette' },
      { id: 'reading', label: 'Reading', description: 'Full text, the reader, new views and Today.', line: 'readerview' },
      { id: 'speech', label: 'Speech', description: 'The computer voice that reads stories aloud.', line: 'speech' },
    ],
  },
  {
    title: 'Library',
    sections: [
      { id: 'feeds', label: 'Feeds', description: 'Subscriptions, filters, saving links and sign-ins.', line: 'feeds' },
      { id: 'listen-watch', label: 'Listen and Watch', description: 'Downloads, sound, new shows and what Watch skips.', line: 'listen' },
      { id: 'books', label: 'Books', description: 'The library, Lights out and other reading apps.', line: 'books' },
      { id: 'storage', label: 'Storage', description: 'What takes up space, what is kept and this device.', line: 'database' },
    ],
  },
  {
    title: 'Connections and server',
    sections: [
      { id: 'server', label: 'Server', description: 'Where this app connects, and how the server works.', line: 'server' },
      { id: 'people', label: 'People', description: 'Who uses this server, and what each may do.', line: 'people', only: 'admins' },
      { id: 'compass', label: 'Compass', description: 'The AI on your server, and what it does.', line: 'sparkle' },
    ],
  },
];

export const SETTINGS_SECTIONS: readonly SettingsSectionInfo[] = SETTINGS_GROUPS.flatMap((group) => group.sections);

/** Each page's name by its slug (the kit's search and the breadcrumb). */
export const SETTINGS_LABELS = Object.fromEntries(SETTINGS_SECTIONS.map((s) => [s.id, s.label])) as Record<SettingsSectionId, string>;

/** The groups a person sees: members do not see the pages for admins. */
export function groupsFor(isAdmin: boolean) {
  return visibleGroups(SETTINGS_GROUPS, (page: SettingsSectionInfo) => isAdmin || page.only !== 'admins');
}

/** The pages a person sees, in order. */
export function sectionsFor(isAdmin: boolean): readonly SettingsSectionInfo[] {
  return groupsFor(isAdmin).flatMap((group) => group.sections);
}

/** Where `/settings` lands on the desktop, which has no list screen of its own (the pane is the list). */
export const FIRST_SETTINGS_SECTION: SettingsSectionId = 'account';

export function isSettingsSection(value: string): value is SettingsSectionId {
  return SETTINGS_SECTIONS.some((s) => s.id === value);
}

export function settingsSection(id: SettingsSectionId): SettingsSectionInfo {
  return SETTINGS_SECTIONS.find((s) => s.id === id) ?? SETTINGS_SECTIONS[0];
}

export function settingsHref(id: SettingsSectionId): string {
  return `/settings/${id}`;
}

export interface SettingsLocation {
  /** The path is a settings path: the shell shows Settings in its pane and stage. */
  open: boolean;
  /** The page on screen; null on `/settings` itself (the list on a phone) and for a slug that is not a page. */
  section: SettingsSectionId | null;
}

/** What a pathname shows: `/settings` (with or without a trailing slash) is the list, `/settings/<slug>` a page. */
export function settingsLocation(pathname: string): SettingsLocation {
  const parts = pathname.split('/').filter(Boolean);
  if (parts[0] !== 'settings') return { open: false, section: null };
  const slug = parts.length === 2 ? decodeURIComponent(parts[1]) : '';
  return { open: true, section: isSettingsSection(slug) ? slug : null };
}
