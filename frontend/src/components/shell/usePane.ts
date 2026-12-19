/**
 * @file usePane.ts
 * @description Lighthouse's rules for Frameer's `usePaneFromStore`: which screens float the pane or have none. The pane docks next to the stage on a wide window unless the person minimised it (⌘\, or the pane's Minimise button). Today has no pane at all (`none`: the rail alone). Settings always has its pane (the sections), even over Today or an open story. Elsewhere it floats (tucked into the rail) while a story is open, in a compact window (up to 1100 px) and when collapsed: it then opens while the pointer rests on the rail or after ⌘\, and closes when the pointer leaves, on Escape, or when a link in it is followed.
 * Why: opening a story gives the story the width, a narrow window must never squeeze the stage, and hover-open gives the pane back without a click. The docked/floating decision, the timers and the shortcut's two actions are Frameer's (`shell/usePane`); the flags live in stores/shell.
 * Used by: DesktopShell, Rail, FloatingPane's caller, PaneParts.
 */
import { usePaneFromStore, type PaneOptions, type PaneState } from '@frameer/shell';
import { useEntriesStore } from '@/stores/entries';
import { useShellStore } from '@/stores/shell';
import { useSettingsRoute } from '@/components/settings/useSettingsRoute';

/** A story is open over the Reading views (beside the list, or filling the stage in the full view): the pane tucks so the story has the width. The shelves keep their own readers. */
export function isReaderOpen({ hasSelected, mediaType }: { hasSelected: boolean; mediaType: string }): boolean {
  return hasSelected && (mediaType === 'all' || mediaType === 'readlater' || mediaType === 'today');
}

export function useReaderOpen(): boolean {
  return useEntriesStore((s) => isReaderOpen({ hasSelected: s.selectedEntry !== null, mediaType: s.mediaType }));
}

/** What Lighthouse asks of Frameer's pane: Settings (a route over the views) has its pane whatever view or story waits under it; Today has none; an open story floats it. */
export function paneOptions({ readerOpen, today, settings }: { readerOpen: boolean; today: boolean; settings: boolean }): PaneOptions {
  return { forceFloating: readerOpen && !settings, none: today && !settings };
}

export function usePane(): PaneState {
  const readerOpen = useReaderOpen();
  const today = useEntriesStore((s) => s.mediaType === 'today');
  const settings = useSettingsRoute().open;
  return usePaneFromStore(
    useShellStore,
    { collapsed: 'paneCollapsed', open: 'floatingOpen', setOpen: 'setFloatingOpen', toggleCollapsed: 'togglePane', toggleOpen: 'toggleFloating', openOnHover: 'openPaneOnHover', closeOnLeave: 'closePaneOnLeave' },
    paneOptions({ readerOpen, today, settings }),
  );
}
