/**
 * @file SyncStatus.tsx
 * @description The suite's sync dot (Frameer's SyncDot) wired to Lighthouse's sync facts: feeds being fetched, read marks waiting to go up, a failed fetch, offline. The words are the app's (`useSyncMark`: "Up to date · updated 08:12", "Fetching 12 feeds") and a click refreshes unless the app is offline or already fetching. The night lamp is just `synced`.
 * Where it sits on a desktop: while the pane docks, in the pane's heading right after the section's name (PaneFrame, `SyncStatus`); while the pane floats or is collapsed, or on a screen without a pane (Today), after the bar's title (`BarSync`: DockedBar, StageBar, Settings' bar, the edition bar). On a phone: PhoneHeader's `status`.
 * Used by: PaneParts, DockedBar, StageBar, SettingsPage, EditionBar, mobile/PhoneHeader.
 */
import { SyncDot, type SyncState } from '@frameer/shell';
import { useSyncMark } from '@/hooks/useSyncMark';
import type { SyncMark } from '@/lib/pictures/syncMark';
import { usePane } from './usePane';

const STATE: Record<SyncMark, SyncState> = { idle: 'synced', night: 'synced', fetch: 'syncing', waiting: 'waiting', offline: 'offline', error: 'error' };

export function SyncStatus() {
  const { state, text, disabled, refresh } = useSyncMark();
  return (
    <SyncDot
      state={STATE[state]}
      label={text}
      onClick={() => {
        if (!disabled) void refresh();
      }}
    />
  );
}

/** The dot for a bar: shown unless the pane docks, since the pane's heading carries it then. */
export function BarSync() {
  const { docked } = usePane();
  return docked ? null : <SyncStatus />;
}
