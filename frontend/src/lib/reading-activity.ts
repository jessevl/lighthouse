/**
 * @file reading-activity.ts
 * @description The reading clock behind the reading week. Every 15 s it asks: is a reader open (a story or an EPUB, read from the stores), is the tab visible, and was there input in the last 3 minutes? If so it adds 15 s to today.
 * A story counts once it has been read for 30 s, an issue for 60 s, a chapter when the open book's chapter label changes. Input is read from passive document listeners; the readers are not touched, and a page turn is a key, a wheel, a tap or a click, so it is input.
 * The decision is a pure function (`advance`) so it is tested without a DOM.
 * Used by: components/layout/ReadingClock (started once from routes/__root).
 */
import { useBooksStore } from '@/stores/books';
import { useEntriesStore } from '@/stores/entries';
import { addToDay } from './reading-week';

export const TICK_MS = 15_000;
export const IDLE_MS = 3 * 60_000;
export const STORY_AFTER_MS = 30_000;
export const ISSUE_AFTER_MS = 60_000;

export type ReaderKind = 'story' | 'book' | 'issue';

/** What is open right now, read from the stores. */
export interface ReaderSnapshot {
  /** `story:12`, `book:3`, `issue:41`; null when nothing is open. */
  key: string | null;
  kind: ReaderKind | null;
  visible: boolean;
  /** The open book's chapter label (books only). */
  chapter: string | null;
}

export interface ActivityState {
  key: string | null;
  /** Active time spent in the open reader. */
  activeMs: number;
  lastChapter: string | null;
  /** Readers already counted this session, so reopening one does not count it twice. */
  counted: ReadonlySet<string>;
}

export const initialActivity: ActivityState = { key: null, activeMs: 0, lastChapter: null, counted: new Set() };

export interface ActivityResult {
  state: ActivityState;
  addMs: number;
  stories: number;
  issues: number;
  chapters: number;
}

/** A reader counts as being read when it is open, the tab is visible and there was input lately. */
export function isReading(snapshot: Pick<ReaderSnapshot, 'key' | 'visible'>, lastInputAt: number, now: number): boolean {
  return snapshot.key !== null && snapshot.visible && now - lastInputAt <= IDLE_MS;
}

/** One tick of the clock. `elapsed` is the time since the previous tick (capped, so a sleeping laptop adds one tick, not hours). */
export function advance(state: ActivityState, snapshot: ReaderSnapshot, lastInputAt: number, now: number, elapsed: number = TICK_MS): ActivityResult {
  const step = Math.min(Math.max(elapsed, 0), TICK_MS);
  // Another reader opened (or none): the time on the old one is over, and its chapter says nothing about the new one.
  const same = snapshot.key !== null && snapshot.key === state.key;
  const base: ActivityState = same ? state : { key: snapshot.key, activeMs: 0, lastChapter: snapshot.kind === 'book' ? snapshot.chapter : null, counted: state.counted };
  const none: ActivityResult = { state: base, addMs: 0, stories: 0, issues: 0, chapters: 0 };
  if (!isReading(snapshot, lastInputAt, now)) return none;

  const activeMs = base.activeMs + step;
  let stories = 0;
  let issues = 0;
  let chapters = 0;
  let counted = base.counted;
  const key = snapshot.key as string;
  if (!counted.has(key)) {
    if (snapshot.kind === 'story' && activeMs >= STORY_AFTER_MS) stories = 1;
    if (snapshot.kind === 'issue' && activeMs >= ISSUE_AFTER_MS) issues = 1;
    if (stories + issues > 0) counted = new Set(counted).add(key);
  }
  let lastChapter = base.lastChapter;
  if (snapshot.kind === 'book') {
    if (snapshot.chapter && lastChapter && snapshot.chapter !== lastChapter) chapters = 1;
    if (snapshot.chapter) lastChapter = snapshot.chapter;
  }
  return { state: { key: snapshot.key, activeMs, lastChapter, counted }, addMs: step, stories, issues, chapters };
}

/** Which reader is open: an EPUB sits over the list, so it wins over a selected story. */
export function readSnapshot(): ReaderSnapshot {
  const visible = typeof document === 'undefined' || document.visibilityState !== 'hidden';
  const books = useBooksStore.getState();
  if (books.isReaderOpen && books.selectedBook) {
    return { key: `book:${books.selectedBook.id}`, kind: 'book', visible, chapter: books.currentChapter || books.progressCache[books.selectedBook.id]?.chapter || null };
  }
  const entry = useEntriesStore.getState().selectedEntry;
  if (entry) return { key: `story:${entry.id}`, kind: 'story', visible, chapter: null };
  return { key: null, kind: null, visible, chapter: null };
}

const INPUT_EVENTS = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;

/** Start the clock. Returns a stop function. Safe to call under StrictMode (it cleans up after itself). */
export function startReadingActivity(): () => void {
  if (typeof document === 'undefined') return () => {};
  let lastInputAt = Date.now();
  const noteInput = () => {
    lastInputAt = Date.now();
  };
  for (const name of INPUT_EVENTS) document.addEventListener(name, noteInput, { passive: true, capture: true });

  // Page turns are input too: a swipe may not reach the document as one of the events above.
  const unsubscribeBook = useBooksStore.subscribe((s, prev) => {
    if (s.currentCfi !== prev.currentCfi) noteInput();
  });

  let state = initialActivity;
  let lastTickAt = Date.now();
  const timer = window.setInterval(() => {
    const now = Date.now();
    const result = advance(state, readSnapshot(), lastInputAt, now, now - lastTickAt);
    state = result.state;
    lastTickAt = now;
    if (result.addMs > 0 || result.stories > 0 || result.issues > 0 || result.chapters > 0) {
      addToDay({ ms: result.addMs, stories: result.stories, issues: result.issues, chapters: result.chapters });
    }
  }, TICK_MS);

  return () => {
    window.clearInterval(timer);
    unsubscribeBook();
    for (const name of INPUT_EVENTS) document.removeEventListener(name, noteInput, { capture: true });
  };
}
