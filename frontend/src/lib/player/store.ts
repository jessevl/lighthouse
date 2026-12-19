/**
 * @file store.ts
 * @description The player's live state: what is loaded, whether it plays, where it is, the rate, the chapter and the sleep timer, plus the extras the views need (the show's rules, the chapter list), the phone's Now playing sheet, whether the desktop band is folded into its pill, and where a video away from its page shows (lib/player/dock). Engines never write here: they call `report`, the controller does. Not persisted as a whole; lib/player/local keeps the last item and the folded band.
 * `usePlayerState()` (api.ts) is the view other surfaces read.
 * Used by: lib/player/controller, lib/player/api, components/player.
 */
import { create } from 'zustand';
import type { FeedMediaRules, QueueItem } from '@/types/api';
import { readLocal, writeLocal } from './local';
import { IDLE_PLAYER, type PlayerChapter, type PlayerState } from './types';
import { dockState, type Corner, type DockView, type VideoDock } from './dock';

export interface PlayerStoreState extends PlayerState {
  /** The show's rules, once known (episodes). */
  rules: FeedMediaRules | null;
  /** The chapters of the loaded item, sorted. */
  chapters: PlayerChapter[];
  /** The phone's layout is showing (set by the player host). */
  phone: boolean;
  /** The phone's Now playing sheet is open. */
  sheetOpen: boolean;
  /** The desktop band is folded into the small pill over the stage (remembered on this device). */
  minimised: boolean;
  /** A video away from its page floats or sits in the band (remembered on this device; lib/player/dock). */
  videoDock: VideoDock;
  /** The floating window's corner (remembered on this device). */
  floatCorner: Corner;
}

export const usePlayerStore = create<PlayerStoreState>(() => ({
  ...IDLE_PLAYER,
  rules: null,
  chapters: [],
  phone: false,
  sheetOpen: false,
  minimised: readLocal().minimised ?? false,
  videoDock: readLocal().videoDock ?? 'float',
  floatCorner: readLocal().floatCorner ?? 'br',
}));

/** Whether two queue items are the same thing to play. */
export const itemKey = (item: Pick<QueueItem, 'kind' | 'entry_id'>): string => `${item.kind}:${item.entry_id}`;

export function setSheetOpen(open: boolean): void {
  usePlayerStore.setState({ sheetOpen: open });
}

/** Shows the player as the floating window (a video), the band's bar or the pill; remembered on this device. */
export function setDockView(view: DockView): void {
  const next = dockState(view);
  usePlayerStore.setState(next);
  writeLocal(next);
}

/** Moves the floating window to a corner; remembered on this device. */
export function setFloatCorner(corner: Corner): void {
  usePlayerStore.setState({ floatCorner: corner });
  writeLocal({ floatCorner: corner });
}
