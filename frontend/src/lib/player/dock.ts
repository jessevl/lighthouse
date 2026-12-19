/**
 * @file dock.ts
 * @description Where a video shows while its own page is not on screen, as pure choices. Three sizes, largest first:
 * the floating window (a 16:9 player in a corner of the window, big enough to watch), the band's bar (a thumbnail in
 * the strip under the stage) and the pill (a small thumbnail in the stage's corner). A video remembers Float or Bar
 * (`videoDock`) and folds into the pill like any other item (`minimised`); audio and stories have only Bar and Pill.
 * The floating window sits in one of the four corners and snaps to the nearest one when dragged.
 * Used by: lib/player/store, components/player/Band, components/player/FloatPlayer.
 */

export type VideoDock = 'float' | 'bar';
export type DockView = 'float' | 'bar' | 'pill';
export type Corner = 'tl' | 'tr' | 'bl' | 'br';

/** What shows for the loaded item: a video can float; the pill wins whenever the player is folded. */
export function dockViewOf(isVideo: boolean, dock: VideoDock, minimised: boolean): DockView {
  if (minimised) return 'pill';
  return isVideo && dock === 'float' ? 'float' : 'bar';
}

/** The state each choice writes. Bar and Pill keep a video's Float/Bar choice apart from folding: the pill opens again as the bar. */
export function dockState(view: DockView): { videoDock?: VideoDock; minimised: boolean } {
  if (view === 'pill') return { minimised: true };
  return { videoDock: view, minimised: false };
}

/** The corner nearest to a point (the dragged window's centre) in an area `width` x `height`. */
export function nearestCorner(x: number, y: number, width: number, height: number): Corner {
  const top = y < height / 2;
  const left = x < width / 2;
  return `${top ? 't' : 'b'}${left ? 'l' : 'r'}` as Corner;
}

/** The floating window's width for a window `viewport` px wide: about a third, never under 360 px or over 640 px, and never wider than the window allows. */
export function floatWidth(viewport: number): number {
  const want = Math.round(viewport * 0.34);
  return Math.max(Math.min(360, viewport - 32), Math.min(640, want));
}
