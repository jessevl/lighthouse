/**
 * @file reader-mode.ts
 * @description Where an open story shows and how it flows, from Open stories: Beside is the scrolling pane reader, Full screen is the paged reader. E-ink and a lifted story always read in pages. The full surface draws the docked story bar across its top and a foot line under the page; the phone surface floats the e-book reader's capsule across its top, with the foot line in flow under the page; Beside shows the foot line under the scrolling story.
 * Used by: ArticleReader, DesktopShell, usePane.
 */
import type { OpenStories } from '@/stores/settings';

export type ReaderSurface = 'pane' | 'over-list' | 'full' | 'phone';
export type ReaderFlow = 'scroll' | 'pages';

export interface ReaderModeInput {
  open: OpenStories;
  /** The device picks the phone shell. */
  phoneShell: boolean;
  /** The stage is too narrow for list and story side by side. */
  narrowStage: boolean;
  eink: boolean;
  /** The reader lifted the story into the full view. */
  lifted: boolean;
}

export function readerMode({ open, phoneShell, narrowStage, eink, lifted }: ReaderModeInput): {
  surface: ReaderSurface;
  flow: ReaderFlow;
} {
  if (phoneShell) {
    return { surface: 'phone', flow: eink || open === 'full' ? 'pages' : 'scroll' };
  }
  if (eink || open === 'full' || lifted) return { surface: 'full', flow: 'pages' };
  return { surface: narrowStage ? 'over-list' : 'pane', flow: 'scroll' };
}

/** True when an open story takes the full-view slot of the desktop shell instead of the pane: Full screen, e-ink, or lifted. The phone has its own shell. */
export function opensFullView({ open, eink, lifted, phoneShell }: Pick<ReaderModeInput, 'open' | 'eink' | 'lifted' | 'phoneShell'>): boolean {
  return readerMode({ open, phoneShell, narrowStage: false, eink, lifted }).surface === 'full';
}
