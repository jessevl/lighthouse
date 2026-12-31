/**
 * @file ViewSheet.tsx
 * @description What the header's ⋮ (More) opens on the phone: a sheet of view actions, Mark all read, the Layout (List, Cards) and Open stories (Scroll, Pages) of this view, Settings, Go offline / Back online, and the other installed suite apps (Frameer's SuiteAppsList, only when Yard lists another). Mark all read shows on article lists only (lib/mark-view-read: the feed, the folder, else the loaded stories, each with its Undo), not on Today. Today adds its own rows first (edition/TodayMore); a card one of them opens takes the sheet's place, as Account does.
 * Used by: PhoneShell.
 */
import { useState } from 'react';
import { SuiteAppsList, useSuiteApps } from '@frameer/shell';
import { api } from '@/api/client';
import { LineIcon } from '@/icons/LineIcon';
import { useOfflineToggle } from '@/components/shell/useOfflineToggle';
import type { ViewSelection } from '@/hooks/useViewNavigation';
import { useSettingsStore, type ListLayout, type OpenStories } from '@/stores/settings';
import { useResolvedView, useViewScope } from '@/lib/view-scope';
import { PhoneSheet, SheetRow } from './PhoneSheet';
import { AccountSheet } from '../AccountMenu';
import { useEntriesStore } from '@/stores/entries';
import { TodayMoreRows, TodayMoreSheet, type TodayCard } from '@/components/edition/TodayMore';
import { canToggleUnread, markAround, toggleUnreadOnly } from '@/lib/triage';

interface ViewSheetProps {
  open: boolean;
  onClose: () => void;
  /** The screen lists stories, so Mark all read and the layout apply. */
  listing: boolean;
  /** Absent where there is nothing to mark (Today's edition): the row is left out. */
  onMarkAllRead?: () => void;
  onFollowSite?: () => void;
  onOpenSettings: () => void;
  onSelectView: (view: ViewSelection) => void;
}

const LAYOUTS: readonly { mode: ListLayout; label: string; icon: 'list' | 'allboards' }[] = [
  { mode: 'list', label: 'List', icon: 'list' },
  { mode: 'cards', label: 'Cards', icon: 'allboards' },
];

// The stored values are beside / full; on the phone they read as Scroll and Pages.
const OPENS: readonly { mode: OpenStories; label: string }[] = [
  { mode: 'beside', label: 'Scroll' },
  { mode: 'full', label: 'Pages' },
];

// Views whose layout is fixed or not a story list.
const loadSuiteApps = () => api.getSuiteApps();

const FIXED_SCOPES = new Set(['books', 'feeds', 'today', 'listen', 'watch']);

export function ViewSheet({ open, onClose, listing, onMarkAllRead, onFollowSite, onOpenSettings, onSelectView }: ViewSheetProps) {
  const { offline, toggle } = useOfflineToggle(onSelectView);
  // A phone has no rail, so the other installed suite apps are listed at the end of the sheet.
  const suiteApps = useSuiteApps(loadSuiteApps);
  const scope = useViewScope();
  const { layout, open: openMode } = useResolvedView(scope);
  const setViewModeForScope = useSettingsStore((s) => s.setViewModeForScope);
  const setOpenModeForScope = useSettingsStore((s) => s.setOpenModeForScope);
  const mediaType = useEntriesStore((st) => st.mediaType);
  const unreadOnly = useEntriesStore((st) => st.status === 'unread');
  const hasOpen = useEntriesStore((st) => st.selectedEntry !== null);
  const [accountOpen, setAccountOpen] = useState(false);
  const [todayCard, setTodayCard] = useState<TodayCard | null>(null);
  const done = (action: () => void) => () => {
    onClose();
    action();
  };
  return (
    <>
    <PhoneSheet open={open && !accountOpen && todayCard === null} onClose={onClose} label="View actions">
      <div className="lh-sheet-head">
        <h2>More</h2>
      </div>
      {listing && !FIXED_SCOPES.has(scope) ? (
        <>
          <div className="lh-vseg" role="group" aria-label="Layout">
            {LAYOUTS.map(({ mode, label, icon }) => (
              <button
                key={mode}
                type="button"
                className="lh-vseg-b"
                data-on={layout === mode}
                aria-pressed={layout === mode}
                onClick={() => setViewModeForScope(scope, mode)}
              >
                <LineIcon name={icon} size={18} inherit />
                {label}
              </button>
            ))}
          </div>
          <div className="lh-vseg" role="group" aria-label="Open stories">
            {OPENS.map(({ mode, label }) => (
              <button
                key={mode}
                type="button"
                className="lh-vseg-b"
                data-on={openMode === mode}
                aria-pressed={openMode === mode}
                onClick={() => setOpenModeForScope(scope, mode)}
              >
                {label}
              </button>
            ))}
          </div>
        </>
      ) : null}
      <div className="lh-lis">
        {listing && mediaType === 'today' ? <TodayMoreRows onDone={onClose} onShow={setTodayCard} /> : null}
        {listing && canToggleUnread(mediaType) ? <SheetRow icon={<LineIcon name="unread" size={18} aria-hidden="true" />} label={unreadOnly ? 'Show every story' : 'Show unread only'} onClick={done(toggleUnreadOnly)} /> : null}
        {listing && hasOpen ? <SheetRow icon={<LineIcon name="markallread" size={18} aria-hidden="true" />} label="Mark above read" onClick={done(() => markAround('above'))} /> : null}
        {listing && hasOpen ? <SheetRow icon={<LineIcon name="markallread" size={18} aria-hidden="true" />} label="Mark below read" onClick={done(() => markAround('below'))} /> : null}
        {listing && onMarkAllRead ? <SheetRow icon={<LineIcon name="markallread" size={18} aria-hidden="true" />} label="Mark all read" onClick={done(onMarkAllRead)} /> : null}
        {onFollowSite ? <SheetRow icon={<LineIcon name="plus" size={18} />} label="Follow a site" onClick={done(onFollowSite)} /> : null}
        <SheetRow icon={<LineIcon name="settings" size={18} />} label="Settings" onClick={done(onOpenSettings)} />
        <SheetRow icon={<LineIcon name="offlinemode" size={18} />} label={offline ? 'Back online' : 'Go offline'} onClick={done(toggle)} />
        <SheetRow icon={<LineIcon name="user" size={18} />} label="Account" onClick={() => setAccountOpen(true)} />
      </div>
      <SuiteAppsList current="lighthouse" apps={suiteApps} onNavigate={onClose} />
    </PhoneSheet>
    <AccountSheet
      open={open && accountOpen}
      onClose={() => {
        setAccountOpen(false);
        onClose();
      }}
    />
    <TodayMoreSheet
      card={open ? todayCard : null}
      onClose={() => {
        setTodayCard(null);
        onClose();
      }}
    />
    </>
  );
}
