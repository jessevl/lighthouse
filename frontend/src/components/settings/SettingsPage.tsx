/**
 * @file SettingsPage.tsx
 * @description A page of Settings as a page of the shell, built from Frameer's settings kit. On the desktop (`SettingsStage`) it fills the stage under the normal docked bar, whose crumb reads "Settings › <Page>" (the page's name the current, bold crumb), or the page's name alone while the pane docks, since the pane's heading row beside it says Settings, and whose right end holds the page's save status; the page scrolls under the bar's blur and starts below it. The body is the kit's `SettingsPageFrame`: a centred column that opens with the page's neutral icon tile left of its name (the page's h1) and its one line (settingsModel), then the page's groups. On a phone (`SettingsPhoneScreen`) `/settings` is the kit's list of pages (SettingsNav) and a page is the same body under the phone header, which names it and carries the Back to the list; the frame's own title gives way to the header's there, and the save status sits above the page.
 * Changes apply as they are made; only typed text has a Save button, and typed text not saved asks before the page is left (unsavedText). Nothing here is a dialog: no close button, backdrop or Escape.
 * Used by: DesktopShell (the stage), PhoneShell (the screen).
 */
import { useState, type ComponentType } from 'react';
import { SettingsPageFrame } from '@frameer/settings/page';
import { LineIcon } from '@/icons/LineIcon';
import { settingsSection, type SettingsSectionId } from './settingsModel';
import { PhoneSettingsNav, SettingsAbout } from './SettingsNav';
import { SettingsStatusSlot } from './ui';
import { useUnsavedTextBlocker } from './unsavedText';
import AppearanceSection from './sections/AppearanceSection';
import ReadingSection from './sections/ReadingSection';
import FeedsSection from './sections/FeedsSection';
import StorageSection from './sections/StorageSection';
import SpeechSection from './sections/SpeechSection';
import CompassSection from './sections/CompassSection';
import BooksSection from './sections/BooksSection';
import ListenWatchSection from './sections/ListenWatchSection';
import AccountSection from './sections/AccountSection';
import ServerSection from './sections/ServerSection';
import PeopleSection from './sections/PeopleSection';
import { BarSync } from '@/components/shell/SyncStatus';
import './settings-page.css';

const SECTIONS: Record<SettingsSectionId, ComponentType> = {
  account: AccountSection,
  appearance: AppearanceSection,
  reading: ReadingSection,
  speech: SpeechSection,
  feeds: FeedsSection,
  'listen-watch': ListenWatchSection,
  books: BooksSection,
  storage: StorageSection,
  server: ServerSection,
  people: PeopleSection,
  compass: CompassSection,
};

/** The page in the kit's frame, with its save status sent to `slot`. */
function SectionBody({ section, slot }: { section: SettingsSectionId; slot: HTMLElement | null }) {
  const Section = SECTIONS[section];
  const { label, description, line } = settingsSection(section);
  useUnsavedTextBlocker();
  return (
    <SettingsStatusSlot.Provider value={slot}>
      <SettingsPageFrame title={label} description={description} line={line}>
        <div className="lh-st-body" data-testid={`${section}-settings`}>
          <Section />
        </div>
      </SettingsPageFrame>
    </SettingsStatusSlot.Provider>
  );
}

export function SettingsStage({ section, paneDocked = false }: { section: SettingsSectionId; paneDocked?: boolean }) {
  const info = settingsSection(section);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  return (
    <div className="lh-st-page" data-testid="settings-page" data-section={section}>
      <div data-docked-bar data-testid="settings-bar" data-story="false" className="lh-dock">
        <nav aria-label="Breadcrumb" className="lh-st-crumbs">
          <ol>
            {paneDocked ? null : (
              <>
                <li className="lh-st-crumb">Settings</li>
                <li aria-hidden="true" className="lh-st-crumb-sep">
                  <LineIcon name="chevright" size={14} inherit />
                </li>
              </>
            )}
            <li>
              <b className="lh-dock-title" aria-current="page">
                {info.label}
              </b>
            </li>
          </ol>
        </nav>
        <BarSync />
        <span style={{ flex: 1 }} />
        <span ref={setSlot} className="lh-st-status" data-testid="settings-status" />
      </div>
      {/* Keyed by page: a new page starts at its top, with fresh state. */}
      <div className="lh-st-scroll" key={section}>
        <SectionBody section={section} slot={slot} />
      </div>
    </div>
  );
}

/**
 * The phone's Settings screens, under PhoneShell's header (which names them and carries Back): the list of pages at
 * `/settings`, a page at `/settings/<section>`. The root is the phone scroller (usePhoneHeader's contract), so the
 * large title collapses with it.
 */
export function SettingsPhoneScreen({ section }: { section: SettingsSectionId | null }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  if (section === null) {
    return (
      <div className="lh-st-phone" data-phone-scroll data-testid="settings-list">
        <nav aria-label="Settings sections" className="lh-st-phone-list">
          <PhoneSettingsNav />
        </nav>
        <SettingsAbout />
      </div>
    );
  }
  return (
    <div className="lh-st-phone" data-phone-scroll data-testid="settings-page" data-section={section} key={section}>
      <div ref={setSlot} className="lh-st-phone-status" data-testid="settings-status" />
      <SectionBody section={section} slot={slot} />
    </div>
  );
}
