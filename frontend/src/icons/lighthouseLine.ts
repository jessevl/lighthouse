/**
 * @file lighthouseLine.ts
 * @description Lighthouse's own line icons in the suite's line style: the sections and actions plus `panelempty`, the Minimise glyph of the pane header. Drawn with the line kit Frameer provides, so they occlude, tint and move like Drift's own.
 * They are registered with Frameer's line kit when this file loads; icons/LineIcon.tsx imports it, so every LineIcon in Lighthouse can draw them.
 * A name Frameer already draws may not be registered again (`registerLineIcons` throws, `NewLineDefs` refuses it at compile time): a shared meaning uses Frameer's drawing, and a drawing that differs on purpose (the solid player marks) takes a name of its own.
 * Used by: icons/LineIcon.tsx, IconGallery.
 */
import { rr } from '@frameer/icons/glass.ts';
import { registerLineIcons, type Draw } from '@frameer/icons/line.ts';

const C24 = (cx: number, cy: number, r: number) => `M${cx - r},${cy}a${r},${r} 0 1 0 ${2 * r},0a${r},${r} 0 1 0 ${-2 * r},0Z`;
const solid = (d: string, cls = '') => `<path class="${cls}" d="${d}" fill="currentColor"/>`;

/** A stroke with its own width and inline style, for the few drawings whose width or paint the kit's `i` would clamp or cannot express (a CSS variable). */
const stk = (d: string, w: number, cls = '', style = '') => `<path class="${cls}" d="${d}" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${style ? ` style="${style}"` : ''}/>`;
const dot = (cx: number, cy: number, r: number, cls = '') => `<circle class="${cls}" cx="${cx}" cy="${cy}" r="${r}" fill="currentColor"/>`;
const ICON_BG = 'var(--icon-bg, var(--paper))';

/** Lighthouse additions, drawn with the line kit helpers: `h.g` (outline), `h.i`, `solid`/`dot`, `h.soft` and `h.faint`. */
const LIGHTHOUSE = {
  panelempty: { name: 'Minimise the pane', draw: (h) => h.g(rr(3, 4, 18, 16, 3.2)) + h.i('M10.3 4.8v14.4', h.sw * 0.9) },
  feeds: { name: 'Feeds', draw: (h) => h.g(rr(3, 3, 18, 18, 4.5)) + dot(8.2, 15.8, 1.6, 'n1') + h.i('M7.4 11.2a5.4 5.4 0 0 1 5.4 5.4', h.sw, 'n2') + h.i('M7.4 6.8a9.8 9.8 0 0 1 9.8 9.8', h.sw, 'n3') },
  unread: { name: 'Unread', draw: (h) => h.g(rr(3, 4, 18, 16, 4)) + h.i('M7 9h7', h.sw, 'r1') + h.i('M7 12.5h10', h.sw, 'r2') + h.i('M7 16h5', h.sw, 'r3') + `<circle class="pop" cx="19.2" cy="4.8" r="3.2" style="fill:var(--coral);stroke:${ICON_BG};stroke-width:1.6"/>` },
  readlater: { name: 'Read later', draw: (h) => `<g class="rib">${h.g('M6 4.6A1.6 1.6 0 0 1 7.6 3h8.8A1.6 1.6 0 0 1 18 4.6V21l-6-4.2L6 21Z')}</g><g class="dn">${h.i('M12 7v5.6M9.3 9.8h5.4')}</g>` },
  // An open spread: two facing pages meeting at the spine, a picture on the left, columns on the right; the right page turns a little at the spine on hover (`.flip`).
  books: { name: 'Books', draw: (h) => h.g('M5 4.8A1.8 1.8 0 0 1 6.8 3H19v15H6.8A1.8 1.8 0 0 0 5 19.8Z') + h.g('M5 19.8A1.8 1.8 0 0 1 6.8 18H19v3H6.8A1.8 1.8 0 0 1 5 19.8Z') + `<g class="rib">${solid('M13.6 3h3.2v6.4l-1.6-1.2-1.6 1.2Z')}</g>` + h.i('M8.4 7.4h3M8.4 10.4h2', 1.4) },
  discover: { name: 'Discover', draw: (h) => h.g(C24(12, 12, 9)) + `<g class="ndl vb">${solid('M15.8 8.2 13.3 13.3 8.2 15.8 10.7 10.7Z')}<path d="M15.8 8.2 10.7 10.7 13.3 13.3Z" fill="${h.soft}"/></g>` },
  listen: { name: 'Listen', draw: () => ([[3.6, 9.5, 5], [7.6, 6.5, 11], [11.6, 3.5, 17], [15.6, 7.5, 9], [19.6, 10, 4]] as const).map(([x, y, hh], i) => solid(rr(x, y, 2.4, hh, 1.2), `eq eq${i + 1}`)).join('') },
  // Watch, a rounded screen with a play triangle that nudges on hover (`.pop`). History reuses `recent`, New reuses `inbox`, Downloaded reuses `download`.
  watch: { name: 'Watch', draw: (h) => h.g(rr(2.8, 4.6, 18.4, 14.8, 4)) + h.g('M10.2 9.2v5.6a.6.6 0 0 0 .9.5l4.7-2.8a.6.6 0 0 0 0-1l-4.7-2.8a.6.6 0 0 0-.9.5Z', 'pop') },
  upnext: { name: 'Up next', draw: (h) => h.i('M3.5 5.5h11', h.sw, 'r1') + h.i('M3.5 10.5h11', h.sw, 'r2') + h.i('M3.5 15.5h5.5', h.sw, 'r3') + h.g('M13.5 13.6v6.2a.7.7 0 0 0 1.05.6l5-3.1a.7.7 0 0 0 0-1.2l-5-3.1a.7.7 0 0 0-1.05.6Z', 'pop') },
  readerview: { name: 'Reader view', draw: (h) => h.g(rr(4, 2.8, 16, 18.4, 3)) + solid(rr(7, 6, 10, 2.4, 1.2)) + h.i('M7 11.4h10', h.sw, 'r1') + h.i('M7 14.6h10', h.sw, 'r2') + h.i('M7 17.8h6', h.sw, 'r3') },
  typography: { name: 'Typography', draw: (h) => `<g class="ca">${h.i('M2.8 18.5 7.4 5.5l4.6 13M4.6 14h5.6')}</g><g class="cb">${h.g(C24(17, 15, 3.6))}${h.i('M20.6 11.2v7.3')}</g>` },
  discussion: { name: 'Discussion', draw: (h) => `<g class="ca">${h.g('M3 6a2.5 2.5 0 0 1 2.5-2.5h9A2.5 2.5 0 0 1 17 6v5a2.5 2.5 0 0 1-2.5 2.5H9.2L5.5 16.4v-2.9A2.5 2.5 0 0 1 3 11Z')}</g><g class="cb">${h.g('M10 11.6a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v4.3a2 2 0 0 1-2 2h-.4v2.7l-3.4-2.7H12a2 2 0 0 1-2-2Z')}</g>` },
  skipads: { name: 'Skip ads', draw: (h) => h.g(rr(2.8, 3.4, 11.4, 17.2, 2.4)) + h.i('M5.6 7.6h5.8M5.6 10.8h3.6', 1.5) + `<g class="mv">${h.i('M15.6 8.6l3.2 3.4-3.2 3.4M19 8.6l3.2 3.4L19 15.4')}</g>` },
  markallread: { name: 'Mark all read', draw: (h) => h.g(rr(3, 3, 18, 18, 4.5)) + h.i('M6.6 12.4l2.6 2.6 5.4-5.8', 1.9, 'tick') + h.i('M12 15l.2.1 5.4-5.9', 1.9, 'tick2') },
  follow: { name: 'Follow', draw: (h) => h.g(rr(2.5, 5.5, 14, 14, 3.6)) + dot(6.6, 15.4, 1.3) + h.i('M6 11.6a3.8 3.8 0 0 1 3.8 3.8M6 8.4a7 7 0 0 1 7 7', 1.5) + `<g class="pl">${h.i('M19 2.6v6.2M15.9 5.7h6.2')}</g>` },
  openoriginal: { name: 'Open original', draw: (h) => h.g(C24(11, 12, 8.2)) + h.i('M2.8 12h16.4M11 3.8c2.4 2.4 3.4 5.2 3.4 8.2s-1 5.8-3.4 8.2c-2.4-2.4-3.4-5.2-3.4-8.2s1-5.8 3.4-8.2Z', 1.4) + `<g class="arr"><circle cx="18.6" cy="5.4" r="3.6" style="fill:${ICON_BG}"/>${h.i('M17 7l3.2-3.2M17.6 3.8h2.6v2.6', 1.6)}</g>` },
  managefeeds: { name: 'Manage feeds', draw: (h) => `<g class="lift">${h.g(rr(3, 3, 18, 7.6, 2.4))}${dot(6.8, 6.8, 1.4)}${h.i('M10.2 6.8h7.4', 1.5)}</g>` + h.g(rr(3, 13.4, 18, 7.6, 2.4)) + h.i('M6.8 17.2h1M10.2 17.2h5.4', 1.5) },
  importopml: { name: 'Import OPML', draw: (h) => h.g('M3.5 7.5a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2Z') + `<g class="flip">${h.i('M4 7l8 6 8-6', 1.6)}</g>` },
  // Drift already has `offline` (a ring with a down arrow, "Keep offline"); this is a shield for the offline-mode state.
  offlinemode: { name: 'Offline', draw: (h) => h.g('M12 3.2 19.5 6v5.6c0 4.5-3.2 7.9-7.5 9.2-4.3-1.3-7.5-4.7-7.5-9.2V6Z') + h.i('M7.5 7.5l9 9', 1.6) + dot(12, 12, 1.4, 'pop') },
  eink: { name: 'E-ink', draw: (h) => h.g(C24(12, 12, 9)) + '<path d="M12 3a9 9 0 0 0 0 18Z" fill="currentColor" fill-opacity=".9"/>' + `<g class="rays vb">${stk('M12 6.4v1.2M12 16.4v1.2M17.6 12h-1.2', h.sw, '', `stroke:${ICON_BG}`)}</g>` },
  speech: { name: 'Speech', draw: (h) => h.g('M3 8.5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z') + stk('M6.5 10.5h0M6.5 13.5h0', 2.4, 'r1') + h.i('M9.8 12h7.8', 1.5, 'r2') },
  // Story bar, listen and drag.
  fullview: { name: 'Full view', draw: () => stk('M14 4h6v6M10 20H4v-6M20 4l-6.5 6.5M4 20l6.5-6.5', 1.8) },
  chevup: { name: 'Previous', draw: () => stk('M6 15l6-6 6 6', 2) },
  chevdown: { name: 'Next', draw: () => stk('M6 9l6 6 6-6', 2) },
  back: { name: 'Back', draw: () => stk('M15 5l-7 7 7 7', 2) },
  // Next paragraph skips a block of text; Next in queue keeps the plain skip-forward shape.
  nextpara: { name: 'Next paragraph', draw: () => stk('M4 6.5h9M4 12h6M4 17.5h9', 2) + stk('M16 8.5l3.5 3.5-3.5 3.5', 2) },
  // Plain marks for the reader, tts and mobile surfaces.
  spinner: { name: 'Loading', draw: () => stk('M12 3.6a8.4 8.4 0 1 0 8.4 8.4', 2) },
  chevright: { name: 'Forward', draw: () => stk('M9 6l6 6-6 6', 2) },
  // Unpin is Frameer's `pin` (the same pushpin outline and stem) struck through, with a band of the surface under the slash, so the two read as one pair.
  unpin: { name: 'Unpin', draw: (h) => h.i('M12 15v6.4') + h.g('M8.6 3.4h6.8a1 1 0 0 1 .9 1.4l-1.3 3.4 2.6 3.2a1 1 0 0 1 .2.6v1.4a.6.6 0 0 1-.6.6H6.8a.6.6 0 0 1-.6-.6V12a1 1 0 0 1 .2-.6L9 8.2 7.7 4.8a1 1 0 0 1 .9-1.4Z') + stk('M4.5 4.5l15 15', h.sw + 2.6, '', `stroke:${ICON_BG}`) + h.i('M4.5 4.5l15 15', h.sw + 0.1) },
  device: { name: 'Another device', draw: () => stk(rr(7, 3, 10, 18, 2.4), 1.8) + stk('M11 18h2', 2) },
  stop: { name: 'Stop', draw: () => stk('M6 6l12 12M18 6 6 18', 2.2) },
  // Today edition.
  // A single front page: the masthead, a picture beside two lines, a line across the foot. On hover the masthead pops and the lines slide in one after another, as the news comes in.
  edition: { name: 'Today', draw: (h) => h.g(rr(3.5, 3, 17, 18, 2.6)) + `<g class="pop">${solid(rr(6, 5.6, 12, 2.4, 1))}</g>` + `<path d="${rr(6, 10.2, 5.4, 4.6, 0.9)}" fill="${h.mid}"/>` + h.i('M13.4 10.8h4.6', 1.5, 'r1') + h.i('M13.4 14.2h3.4', 1.5, 'r2') + h.i('M6.2 17.8h11.8', 1.5, 'r3') },
  briefing: { name: 'Briefing', draw: (h) => h.i('M5 7h14M5 12h14M5 17h9') },
  longread: { name: 'Long read', draw: (h) => h.g('M5 4.8A1.8 1.8 0 0 1 6.8 3H19v15H6.8A1.8 1.8 0 0 0 5 19.8Z') },
  // The kit sweep: the last surfaces that imported lucide (books, settings, feeds and the dormant player and video).
  // Move up and Move down: the row, the faint place it moves to, and an arrow that lifts or falls on hover. Sort keeps its three lines.
  moveup: { name: 'Move up', draw: (h) => `<path d="${rr(3, 3.5, 11, 7, 2.2)}" fill="${h.faint}"/>` + h.g(rr(3, 13.5, 11, 7, 2.2)) + h.i('M6 17h5', h.sw * 0.9) + `<g class="lift">${h.i('M18.5 20V5M15.3 8.2 18.5 5l3.2 3.2')}</g>` },
  movedown: { name: 'Move down', draw: (h) => h.g(rr(3, 3.5, 11, 7, 2.2)) + h.i('M6 7h5', h.sw * 0.9) + `<path d="${rr(3, 13.5, 11, 7, 2.2)}" fill="${h.faint}"/>` + `<g class="dn">${h.i('M18.5 4v15M15.3 15.8 18.5 19l3.2-3.2')}</g>` },
  account: { name: 'Account', draw: (h) => h.g(C24(12, 8.2, 4.2), 'lift') + h.g('M4.2 20.6a7.8 7.8 0 0 1 15.6 0Z') },
  hide: { name: 'Hide', draw: (h) => h.g('M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z') + h.g(C24(12, 12, 3)) + stk('M4.5 4.5l15 15', 4, '', `stroke:${ICON_BG}`) + h.i('M4.5 4.5l15 15') },
  podcast: { name: 'Podcast', draw: (h) => h.i('M4 15.5V12a8 8 0 0 1 16 0v3.5') + h.g(rr(3, 13.5, 4.6, 7, 1.8), 'ca') + h.g(rr(16.4, 13.5, 4.6, 7, 1.8), 'cb') },
  shuffle: { name: 'Shuffle', draw: () => stk('M3 7h3.5c4.5 0 6.5 10 11 10H21M3 17h3.5c1.8 0 3-1.6 4.1-3.5M13.4 10.5C14.5 8.6 15.7 7 17.5 7H21M18 4l3 3-3 3M18 14l3 3-3 3', 1.8) },
  // Today's tile menu: Lead with this (the front page's lead block fills) and Fewer like this (three rows, the last struck off).
  lead: { name: 'Lead with this', draw: (h) => h.g(rr(3.5, 3, 17, 18, 2.6)) + `<g class="pop">${solid(rr(6, 5.6, 12, 6.4, 1.2))}</g>` + h.i('M6.2 15h11.6', 1.5, 'r1') + h.i('M6.2 18h7.4', 1.5, 'r2') },
  fewer: { name: 'Fewer like this', draw: (h) => h.i('M4 6.5h11', h.sw, 'r1') + h.i('M4 12h8', h.sw, 'r2') + h.i('M4 17.5h5', h.sw, 'r3') + `<g class="pl">${h.g(C24(17.5, 16.5, 4.2))}${h.i('M15.4 16.5h4.2', 1.6)}</g>` },
  // Player and video controls: solid marks, on purpose. They sit inside the filled play button and the dark video bar, where Frameer's outlined, occluding `play`, `pause` and `mute` would read hollow, so the transport keeps its own names.
  playsolid: { name: 'Play', draw: () => solid('M7.5 4.8v14.4a.8.8 0 0 0 1.2.7l11.6-7.2a.8.8 0 0 0 0-1.4L8.7 4.1a.8.8 0 0 0-1.2.7Z') },
  pausesolid: { name: 'Pause', draw: () => solid(rr(6, 4.5, 4, 15, 1.2)) + solid(rr(14, 4.5, 4, 15, 1.2)) },
  skipback: { name: 'Previous', draw: () => solid('M18 5.6v12.8a.8.8 0 0 1-1.25.66L8.6 13.3a1.6 1.6 0 0 1 0-2.6l8.15-5.76A.8.8 0 0 1 18 5.6Z') + solid(rr(5, 5, 2.6, 14, 1.2)) },
  skipforward: { name: 'Next', draw: () => solid('M6 5.6v12.8a.8.8 0 0 0 1.25.66l8.15-5.76a1.6 1.6 0 0 0 0-2.6L7.25 4.94A.8.8 0 0 0 6 5.6Z') + solid(rr(16.4, 5, 2.6, 14, 1.2)) },
  seekback: { name: 'Back 15 seconds', draw: () => stk('M4.6 12a7.4 7.4 0 1 0 2.2-5.3L4.6 9M4.6 4.4V9h4.6', 1.8) },
  seekforward: { name: 'Forward 15 seconds', draw: () => stk('M19.4 12a7.4 7.4 0 1 1-2.2-5.3L19.4 9M19.4 4.4V9h-4.6', 1.8) },
  volume: { name: 'Volume', draw: () => solid('M4 9.5v5a1 1 0 0 0 1 1h2.6l4.4 3.6a.6.6 0 0 0 1-.5V5.4a.6.6 0 0 0-1-.5L7.6 8.5H5a1 1 0 0 0-1 1Z') + stk('M16 9a4.2 4.2 0 0 1 0 6M18.6 6.4a8 8 0 0 1 0 11.2', 1.8) },
  volumeoff: { name: 'Mute', draw: () => solid('M4 9.5v5a1 1 0 0 0 1 1h2.6l4.4 3.6a.6.6 0 0 0 1-.5V5.4a.6.6 0 0 0-1-.5L7.6 8.5H5a1 1 0 0 0-1 1Z') + stk('M16 9.5l5 5M21 9.5l-5 5', 1.8) },
  sleep: { name: 'Sleep timer', draw: () => stk('M19.5 14.6A7.8 7.8 0 1 1 9.4 4.5a6.2 6.2 0 0 0 10.1 10.1Z', 1.8) },
  exitfull: { name: 'Leave full view', draw: () => stk('M20 10h-6V4M4 14h6v6M14 10l6.5-6.5M10 14l-6.5 6.5', 1.8) },
  dockfloat: { name: 'Float the player', draw: () => stk(rr(2.5, 4.5, 19, 15, 2.6), 1.8) + solid(rr(12, 11.5, 7, 5.5, 1.2)) },
  // Where a player sits, drawn as the window with the player in it: the floating window (`dockfloat`, above), the bar along the foot, the pill in the corner. Frameer's `pip` is the generic picture-in-picture; these three are one family.
  tv: { name: 'TV', draw: () => stk(rr(2.5, 7, 19, 13, 2.6), 1.8) + stk('M8.5 3l3.5 3.6L15.5 3', 1.8) },
  dockbar: { name: 'Play in the bar', draw: () => stk(rr(2.5, 4.5, 19, 15, 2.6), 1.8) + solid(rr(5, 14.5, 14, 2.6, 1.2)) },
  dockpill: { name: 'Shrink to the corner', draw: () => stk(rr(2.5, 4.5, 19, 15, 2.6), 1.8) + solid(rr(13.5, 14.5, 5.5, 2.6, 1.3)) },
  // The video page's two widths: wide (theater) and the default box. Frameer's `square` is the whiteboard's rectangle shape.
  theater: { name: 'Wide player', draw: () => stk(rr(2, 6.5, 20, 11, 2.4), 1.8) },
  defaultplayer: { name: 'Default player', draw: () => stk(rr(5, 5, 14, 14, 2.4), 1.8) },
  // Live TV: captions (a screen with two C's), the lights (a lamp: down dims the page around the screen), and the guide grid (rows of programmes).
  captions: { name: 'Captions', draw: () => stk(rr(2.5, 5, 19, 14, 3), 1.8) + stk('M10.6 10.2a2.3 2.3 0 1 0 0 3.6M17 10.2a2.3 2.3 0 1 0 0 3.6', 1.6) },
  lights: { name: 'Lights', draw: () => stk('M8.2 3.5h7.6l3 6.5H5.2Z', 1.8) + stk('M12 10v8.5M8.5 20.5h7', 1.8) },
  guide: { name: 'Guide', draw: () => stk(rr(2.5, 4.5, 19, 15, 2.6), 1.8) + solid(rr(5.5, 8.2, 5, 2.4, 1.2)) + solid(rr(11.8, 8.2, 6.7, 2.4, 1.2)) + solid(rr(5.5, 13.4, 8.4, 2.4, 1.2)) + solid(rr(15.2, 13.4, 3.3, 2.4, 1.2)) },
} satisfies Record<string, { name: string; draw: Draw }>;

registerLineIcons(LIGHTHOUSE);

/** The names Lighthouse adds, for the gallery. */
export const LIGHTHOUSE_LINE_NAMES = Object.keys(LIGHTHOUSE) as (keyof typeof LIGHTHOUSE)[];

declare module '@frameer/icons/line' {
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type -- declaration merging: the interface only adds names through `extends`
  interface ExtraLineNames extends Record<keyof typeof LIGHTHOUSE, true> {}
}
