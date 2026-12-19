/**
 * @file settingsModel.test.ts
 * @description Settings' routes and pane as rules: which pathnames are Settings and which page they show, the slugs, the three groups and who sees which page, and the searchable index (matched by Frameer's settings kit).
 */
import { describe, expect, it } from 'vitest';
import { searchSettings } from '@frameer/settings/model';
import {
  FIRST_SETTINGS_SECTION,
  SETTINGS_GROUPS,
  SETTINGS_LABELS,
  SETTINGS_SECTIONS,
  groupsFor,
  sectionsFor,
  isSettingsSection,
  settingsHref,
  settingsLocation,
  settingsSection,
} from './settingsModel';
import { SETTING_ENTRIES } from './settingsSearch';

const ids = (sections: ReadonlyArray<{ id: string }>) => sections.map((s) => s.id);
const find = (query: string) => [...new Set(searchSettings(query, SETTINGS_LABELS, SETTING_ENTRIES).map((e) => e.section))];

describe('settingsLocation', () => {
  it('is closed off the settings paths', () => {
    expect(settingsLocation('/')).toEqual({ open: false, section: null });
    expect(settingsLocation('/login')).toEqual({ open: false, section: null });
    expect(settingsLocation('/settingsx')).toEqual({ open: false, section: null });
  });
  it('is the list at /settings, with or without the trailing slash', () => {
    expect(settingsLocation('/settings')).toEqual({ open: true, section: null });
    expect(settingsLocation('/settings/')).toEqual({ open: true, section: null });
  });
  it('is a section at /settings/<slug>', () => {
    expect(settingsLocation('/settings/appearance')).toEqual({ open: true, section: 'appearance' });
    expect(settingsLocation('/settings/listen-watch/')).toEqual({ open: true, section: 'listen-watch' });
  });
  it('shows no section for a slug that is not one, or a deeper path', () => {
    expect(settingsLocation('/settings/nope')).toEqual({ open: true, section: null });
    expect(settingsLocation('/settings/appearance/more')).toEqual({ open: true, section: null });
  });
});

describe('sections', () => {
  it('has eleven pages in three groups, Account first', () => {
    expect(SETTINGS_GROUPS.map((g) => [g.title, ids(g.sections)])).toEqual([
      ['You', ['account', 'appearance', 'reading', 'speech']],
      ['Library', ['feeds', 'listen-watch', 'books', 'storage']],
      ['Connections and server', ['server', 'people', 'compass']],
    ]);
    expect(new Set(ids(SETTINGS_SECTIONS)).size).toBe(11);
    expect(FIRST_SETTINGS_SECTION).toBe('account');
  });
  it('knows its slugs and addresses', () => {
    expect(isSettingsSection('account')).toBe(true);
    expect(isSettingsSection('storage')).toBe(true);
    expect(isSettingsSection('Account')).toBe(false);
    expect(isSettingsSection('')).toBe(false);
    expect(settingsSection('speech').label).toBe('Speech');
    expect(settingsHref('listen-watch')).toBe('/settings/listen-watch');
  });
  it('gives every page a line icon and a one-sentence description', () => {
    for (const section of SETTINGS_SECTIONS) {
      expect(section.line).toBeTruthy();
      expect(section.description).toMatch(/^[A-Z]/);
      expect(section.description).toMatch(/[^.]\.$/);
    }
  });
});

describe('sectionsFor', () => {
  it('keeps People for admins and takes it from members', () => {
    expect(ids(sectionsFor(true))).toContain('people');
    expect(ids(sectionsFor(false))).not.toContain('people');
    expect(ids(sectionsFor(false))).toHaveLength(SETTINGS_SECTIONS.length - 1);
    expect(groupsFor(false).map((g) => ids(g.sections))[2]).toEqual(['server', 'compass']);
  });
});

describe('the settings index', () => {
  it('points every setting at a page that exists', () => {
    for (const entry of SETTING_ENTRIES) expect(isSettingsSection(entry.section)).toBe(true);
  });
  it('finds a setting by its name or the words that also mean it', () => {
    expect(find('opml')).toEqual(['feeds']);
    expect(find('dark')).toEqual(['appearance']);
    expect(find('lights out')).toEqual(['books']);
    expect(find('voice')).toContain('speech');
    expect(find('sponsors')).toEqual(['listen-watch']);
  });
  it('finds nothing for words no setting holds', () => {
    expect(find('zebra')).toEqual([]);
  });
});
