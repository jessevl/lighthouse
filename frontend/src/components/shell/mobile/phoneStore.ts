/**
 * @file phoneStore.ts
 * @description Which phone-only screen sits in front of the entry list: the Feeds index (the Reading pane, full screen). Everything else is a view of the entries store. Not persisted: a reload lands on Today.
 * It also holds what a section view asks of the phone header (`header`, set through `usePhoneHeader`): Listen and Watch name their screen, its subtitle, a back button and their tools there instead of drawing a header of their own.
 * Used by: PhoneShell, the Today route (tab logic), PhoneFeeds, PhoneSaved, usePhoneHeader.
 */
import type { ReactNode } from 'react';
import { create } from 'zustand';

export type PhoneScreen = 'feeds' | null;

/** What a view puts in the phone header. Every field is optional: what is left out keeps the shell's own value. */
export interface PhoneHeaderConfig {
  /** The large title (and the compact pill once the list scrolls). */
  title?: string;
  /** The quiet line under the large title. */
  subtitle?: string;
  /** Shows a back button in place of the mark. */
  onBack?: () => void;
  backLabel?: string;
  /** Tools in the header row, before Search and More (Listen's +). */
  actions?: ReactNode;
  /** The screen draws its own heading (a show's page): no large title, the compact pill shows at once. The view's scroller then pads by `--lh-head-row` only. */
  compact?: boolean;
}

interface PhoneState {
  screen: PhoneScreen;
  setScreen: (screen: PhoneScreen) => void;
  /** The header a mounted view asked for, with the token of the view that owns it. */
  header: (PhoneHeaderConfig & { owner: symbol }) | null;
  setHeader: (header: (PhoneHeaderConfig & { owner: symbol }) | null) => void;
}

export const usePhoneStore = create<PhoneState>((set) => ({
  screen: null,
  setScreen: (screen) => set({ screen }),
  header: null,
  setHeader: (header) => set({ header }),
}));
