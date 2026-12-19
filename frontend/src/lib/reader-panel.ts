/**
 * @file reader-panel.ts
 * @description The numbers and choices behind the reading panel and the story panel: the size slider in px over the stored percent, the snapped slider ranges, which page colours a theme offers, and the top comment of a discussion.
 * Used by: components/reader/ReadingPanel.
 */
import type { HNComment, RedditComment } from '@/api/comments';
import type { EpubReaderTheme } from '@/lib/epub-reader-themes';

/** Body size at 100 %, in px (the 18 px reading size). */
export const BASE_FONT_PX = 18;
export const SIZE_PX = { min: 14, max: 28, step: 1 } as const;
export const LINE_HEIGHT = { min: 1.4, max: 2.2, step: 0.05 } as const;
export const WIDTH = { min: 480, max: 960, step: 40 } as const;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** The stored percent as the whole px the slider shows. */
export function percentToPx(percent: number): number {
  return Math.round((BASE_FONT_PX * percent) / 100);
}

/** A px size as the percent the settings store keeps. */
export function pxToPercent(px: number): number {
  return Math.round((snapSizePx(px) / BASE_FONT_PX) * 100);
}

export function snapSizePx(px: number): number {
  return clamp(Math.round(px), SIZE_PX.min, SIZE_PX.max);
}

export function snapLineHeight(value: number): number {
  const steps = Math.round((value - LINE_HEIGHT.min) / LINE_HEIGHT.step);
  return Number(clamp(LINE_HEIGHT.min + steps * LINE_HEIGHT.step, LINE_HEIGHT.min, LINE_HEIGHT.max).toFixed(2));
}

export function snapWidth(value: number): number {
  const steps = Math.round((value - WIDTH.min) / WIDTH.step);
  return clamp(WIDTH.min + steps * WIDTH.step, WIDTH.min, WIDTH.max);
}

const LIGHT_PAGES: EpubReaderTheme[] = ['light', 'paper', 'sepia', 'sage', 'dusk'];
const DARK_ONLY_PAGES: EpubReaderTheme[] = ['slate', 'dark', 'black'];

/** The pages the panel offers: the five; Slate, Dark and Black only when the app is dark; and under E-ink just its two pages. */
export function pageChoices({ appIsDark, einkMode }: { appIsDark: boolean; einkMode: boolean }): EpubReaderTheme[] {
  if (einkMode) return ['eink', 'eink-dark'];
  return appIsDark ? [...LIGHT_PAGES, ...DARK_ONLY_PAGES] : LIGHT_PAGES;
}

/** Why the set of pages is the size it is, said under the swatches, or nothing when every page is offered. */
export function pageChoicesNote({ appIsDark, einkMode }: { appIsDark: boolean; einkMode: boolean }): string | undefined {
  if (einkMode) return 'E-ink has two pages, black on white and white on black.';
  return appIsDark ? undefined : 'Slate, Dark and Black show when the app is dark.';
}

/** The first top-level comment of a Hacker News thread, or the highest scored one of a Reddit thread. */
export type TopComment =
  | { source: 'hn'; author: string; html: string; points: null }
  | { source: 'reddit'; author: string; html: string; points: number };

export function selectTopComment(
  source: 'hn' | 'reddit' | null,
  hn: HNComment[],
  reddit: RedditComment[],
  decodeHtml: (html: string) => string = (html) => html,
): TopComment | null {
  if (source === 'hn') {
    const first = hn.find((comment) => comment.text);
    return first ? { source: 'hn', author: first.by, html: first.text, points: null } : null;
  }
  if (source === 'reddit') {
    let best: RedditComment | null = null;
    for (const comment of reddit) {
      if (!comment.body_html && !comment.body) continue;
      if (!best || comment.score > best.score) best = comment;
    }
    return best ? { source: 'reddit', author: best.author, html: decodeHtml(best.body_html || best.body), points: best.score } : null;
  }
  return null;
}

const pad = (n: number) => String(n).padStart(2, '0');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Today, 09:12", "Yesterday, 18:40", or "12 Mar 2026, 07:05" in local time. */
export function formatPublished(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000);
  if (days === 0) return `Today, ${time}`;
  if (days === 1) return `Yesterday, ${time}`;
  return `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}, ${time}`;
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

/** The Details row "Full text": how the story's text got here, from the feed's fetch policy. */
export function fullTextLabel(policy: string | undefined, readerLoaded: boolean): string {
  if (policy === 'always') return 'Fetched when syncing';
  if (policy === 'on_demand') return 'Fetched on open';
  return readerLoaded ? 'Fetched in reader view' : 'Feed text only';
}

/** The two panels of an open story: the text options, and the story itself (details and discussion). */
export type PanelKind = 'settings' | 'story';
/** Which part of the story panel to scroll to. */
export type StoryFocus = 'details' | 'discussion';
export interface OpenPanel {
  kind: PanelKind;
  focus: StoryFocus | null;
}

/**
 * What the panel slot shows after `request`: the same panel again closes it (a request for a part of the story panel
 * only closes it when that part is already on show), anything else opens or switches to the request.
 */
export function nextPanel(current: OpenPanel | null, request: OpenPanel): OpenPanel | null {
  if (!current || current.kind !== request.kind) return request;
  if (request.focus !== null && current.focus !== request.focus) return request;
  return null;
}

/** The story panel's title: "Discussion" when it was opened from the Discussion button. */
export function storyPanelTitle(focus: StoryFocus | null): string {
  return focus === 'discussion' ? 'Discussion' : 'Story';
}
