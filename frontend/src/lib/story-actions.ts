/**
 * @file story-actions.ts
 * @description The story's action list, as pure data: the order of the bar, which buttons a story has, which of them fold into More at a given width, and the one More list that the desktop menu and the phone sheet both draw. No React and no stores, so the order and the fold are unit-tested.
 * Used by: StoryBar, MoreList, the paged and phone adapters.
 */
import type { LineName } from '@/icons/LineIcon';

export type BarId = 'exit' | 'prevnext' | 'where' | 'listen' | 'readerview' | 'discussion' | 'readlater' | 'share' | 'aa' | 'more';
export type DroppableId = 'share' | 'discussion' | 'readerview' | 'listen' | 'readlater';
export type StorySurface = 'pane' | 'full' | 'phone';

/** The bar left to right; each inner list is a group, and a hairline follows the second and third. */
export const BAR_ORDER: BarId[][] = [
  ['exit', 'prevnext', 'where'],
  ['listen', 'readerview', 'discussion'],
  ['readlater', 'share'],
  ['aa', 'more'],
];

/** What folds into More first. */
export const DROP_ORDER: DroppableId[] = ['share', 'discussion', 'readerview', 'listen', 'readlater'];

/** Never fold. */
export const ALWAYS: BarId[] = ['exit', 'prevnext', 'aa', 'more'];

export interface StoryActionState {
  isUnread: boolean;
  readLater: boolean;
  isListening: boolean;
  isReaderView: boolean;
  canUseReaderView: boolean;
  hasComments: boolean;
  commentCount?: number;
  /** The computer voice can read this story (Compass is there and speaks the story's language). Absent means yes. */
  canListen?: boolean;
}

/** The groups a story shows: Reader view needs `canUseReaderView`, Discussion needs comments, Listen the computer voice. Nothing else is reordered. */
export function barActions(state: Pick<StoryActionState, 'canUseReaderView' | 'hasComments' | 'canListen'>): BarId[][] {
  return BAR_ORDER.map((group) => group.filter((id) => (id === 'readerview' ? state.canUseReaderView : id === 'discussion' ? state.hasComments : id === 'listen' ? state.canListen !== false : true)));
}

// Widths: .tb 34, .pill2 68, .vs 1 + 2 x 4, gap 4, padding 2 x 10.
const TB = 34;
const PILL = 68;
const VS = 9;
const GAP = 4;
const PAD = 20;
/**
 * The least the crumb needs: the favicon and a feed name that can still be read. Tuned so the bar holds
 * (760 px: nothing folds; 580 px: nothing; 430 px: four) with all five actions present.
 */
export const CRUMB_MIN = 165;

export interface FoldInput {
  width: number;
  hasExit: boolean;
  /** The droppable actions this story has. */
  present: DroppableId[];
}

/** The width the bar needs with `visible` droppable actions on it. */
function needed(visible: DroppableId[], hasExit: boolean): number {
  const groups = [new Set<DroppableId>(['listen', 'readerview', 'discussion']), new Set<DroppableId>(['readlater', 'share'])];
  const dividers = groups.filter((g) => visible.some((id) => g.has(id))).length;
  const items = (hasExit ? 1 : 0) + 1 + 1 + visible.length + dividers + 2;
  return PAD + (hasExit ? TB : 0) + PILL + 2 * TB + visible.length * TB + dividers * VS + (items - 1) * GAP + CRUMB_MIN;
}

/**
 * The actions that fold into More at this width, in the order they leave. They go two at a time, so the bar does not
 * flicker between neighbouring widths while a pane is dragged.
 */
export function foldActions({ width, hasExit, present }: FoldInput): DroppableId[] {
  const order = DROP_ORDER.filter((id) => present.includes(id));
  for (let hidden = 0; hidden <= order.length; hidden += 2) {
    const fold = Math.min(hidden, order.length);
    const visible = present.filter((id) => !order.slice(0, fold).includes(id));
    if (needed(visible, hasExit) <= width) return order.slice(0, fold);
  }
  return order;
}

export interface MoreItem {
  id: string;
  label: string;
  icon: LineName;
  shortcut?: string;
  /** A toggle that is on (Read later, Reader view). */
  checked?: boolean;
  danger?: boolean;
  /** A quiet value on the right (a comment count, or "Feed ›" on the phone). */
  value?: string | number;
  disabled?: boolean;
}

export type MoreEntry = MoreItem | { sep: true };

export const isSep = (entry: MoreEntry): entry is { sep: true } => 'sep' in entry && entry.sep === true;

/** What a hidden bar action looks like as a row. */
function hiddenRow(id: DroppableId, state: StoryActionState): MoreItem {
  switch (id) {
    case 'share':
      return { id, label: 'Share', icon: 'share' };
    case 'discussion':
      return { id, label: 'Discussion', icon: 'discussion', value: state.commentCount || undefined, checked: undefined };
    case 'readerview':
      return { id, label: 'Reader view', icon: 'readerview', checked: state.isReaderView };
    case 'listen':
      return { id, label: 'Listen', icon: 'listen', shortcut: 'L', checked: state.isListening };
    case 'readlater':
      return { id, label: 'Read later', icon: 'readlater', shortcut: 'S', checked: state.readLater };
  }
}

/** The bar order of the hidden ones (the order a reader sees on the bar), not the order they fold in. */
const BAR_DROPPABLE: DroppableId[] = ['listen', 'readerview', 'discussion', 'readlater', 'share'];

export interface MoreInput {
  state: StoryActionState;
  hidden: DroppableId[];
  surface: StorySurface;
  /** The story was lifted from the pane into the full view. */
  lifted?: boolean;
  /** The phone adds the feed row. */
  feedTitle?: string;
}

/** The one More list: the actions that left the bar, a hairline, then the rest. */
export function moreItems({ state, hidden, surface, lifted, feedTitle }: MoreInput): MoreEntry[] {
  const out: MoreEntry[] = BAR_DROPPABLE.filter((id) => hidden.includes(id)).map((id) => hiddenRow(id, state));
  if (out.length > 0) out.push({ sep: true });
  out.push({ id: 'toggleRead', label: state.isUnread ? 'Mark as read' : 'Mark as unread', icon: 'complete', shortcut: 'M' });
  out.push({ id: 'openOriginal', label: 'Open original', icon: 'openoriginal', shortcut: 'V' });
  if (state.canUseReaderView && state.isReaderView) out.push({ id: 'refetch', label: 'Fetch full article again', icon: 'refresh' });
  if (state.canListen !== false) out.push({ id: 'queue', label: 'Add to Listen queue', icon: 'upnext' });
  out.push({ id: 'details', label: 'Story details', icon: 'info', shortcut: 'I' });
  if (surface === 'pane') out.push({ id: 'fullView', label: 'Full view', icon: 'fullview', shortcut: 'F' });
  else if (lifted) out.push({ id: 'fullView', label: 'Back to the pane', icon: 'back' });
  if (surface === 'phone' && feedTitle) out.push({ id: 'feed', label: feedTitle, icon: 'feeds', value: 'Feed ›' });
  if (surface !== 'phone') {
    out.push({ sep: true });
    out.push({ id: 'close', label: 'Close', icon: 'close', shortcut: 'Esc' });
  }
  return out;
}

/** The droppable actions that never sit on a skin's bar: the phone's bottom capsule carries Listen and Read later (Aa and More are its own). */
export const PHONE_HIDDEN: DroppableId[] = ['readerview', 'discussion', 'share'];
