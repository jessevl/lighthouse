/**
 * @file origin.ts
 * @description Where the video page was opened from (New, Watch later, History, a channel), so Back, Esc and the end card go back there and the breadcrumb can say so. A module variable, not state: nothing renders from it directly.
 * Used by: WatchView (records it), VideoPage, EndCard.
 */
import type { WatchView } from '@/stores/media';

let origin: WatchView = { name: 'new' };

/** Called with every view; the video page itself is never an origin. */
export function rememberOrigin(view: WatchView): void {
  if (view.name !== 'video') origin = view;
}

export function getOrigin(): WatchView {
  return origin;
}

/** "New", "Watch later", "History", the channel's name, or "Channels". */
export function originLabel(view: WatchView, channelTitle?: string): string {
  switch (view.name) {
    case 'later':
      return 'Watch later';
    case 'history':
      return 'History';
    case 'search':
      return 'Search YouTube';
    case 'channel':
      return channelTitle ?? 'Channels';
    default:
      return 'New';
  }
}
