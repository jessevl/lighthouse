/**
 * @file ui.tsx
 * @description What is left of Lighthouse's own settings parts now that every Settings page is built from Frameer's settings kit: the small switch that a show's settings and the speed menu use, and a page's quiet save status ("Saving…", "Saved", "Couldn’t save — retry"), which `SectionTitle` puts where the page keeps it (`SettingsStatusSlot`: the docked bar on the desktop, the top of the screen on a phone). Styles live in settings.css.
 * Used by: SettingsPage, the Settings pages with server settings, ShowPage and SpeedSleepMenus (Switch).
 */
/* eslint-disable react-refresh/only-export-components -- the status slot's context is exported with the parts that use it */
import React, { createContext, useContext } from 'react';
import { createPortal } from 'react-dom';
import './settings.css';
import type { SaveStatus } from '@/lib/autosave';

interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Accessible name when there is no labelled row around it. */
  label?: string;
  labelledBy?: string;
  disabled?: boolean;
  testId?: string;
}

/** A small switch for a menu or a show's settings (Settings' own rows use the kit's). */
export const Switch: React.FC<SwitchProps> = ({ checked, onChange, label, labelledBy, disabled, testId }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={labelledBy ? undefined : label}
    aria-labelledby={labelledBy}
    className="st-swb"
    data-testid={testId}
    disabled={disabled}
    onClick={() => onChange(!checked)}
  >
    <span className="st-sw" />
  </button>
);

/** The quiet "Saved" / "Couldn't save" line of a page with server settings. */
export const SaveStatusLine: React.FC<{ status: SaveStatus; onRetry: () => void }> = ({ status, onRetry }) => (
  <span className={`st-status${status === 'error' ? ' st-err' : ''}`} aria-live="polite">
    {status === 'saving' && 'Saving…'}
    {status === 'saved' && 'Saved'}
    {status === 'error' && (
      <>
        Couldn’t save —
        <button type="button" onClick={onRetry}>retry</button>
      </>
    )}
  </span>
);

/** Where the page around a section shows its save status (an element of SettingsPage), or null outside one. */
export const SettingsStatusSlot = createContext<HTMLElement | null>(null);

/**
 * A page's save status, in the page's status slot. The page names itself (its icon, name and line, from settingsModel), so
 * `title` stays for the reader of the page's code.
 */
export const SectionTitle: React.FC<{ title: string; status?: SaveStatus; onRetry?: () => void }> = ({ status, onRetry }) => {
  const slot = useContext(SettingsStatusSlot);
  if (status === undefined || !onRetry || !slot) return null;
  return createPortal(<SaveStatusLine status={status} onRetry={onRetry} />, slot);
};
