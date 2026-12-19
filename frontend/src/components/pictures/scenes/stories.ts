/**
 * @file stories.ts
 * @description Draws a story's clay object on its feed's hue to fill a box. The objects are the fourteen drawn for stories, the Science family, a cup, and objects the empty states and ways in already drew (wrapped so they take the story's seed and stand on its hue). Each is fitted by its own outline (fit.ts) like the empty states' objects, with room for its soft shadow on the side away from the sun. A story picture is one still frame: lists of stories do not move, and the day's light stays out (no lamp glows).
 *
 * Used by: Pictures (StoryCanvas, ArticleCoverCanvas).
 */
import type { HueName } from '@frameer/lib/hues';
import type { EmptyObject } from '@/lib/pictures/emptyScenes';
import type { StoryObject } from '@/lib/pictures/topics';
import { clayFor } from '../draw';
import { fitTo, outlineOf, type Outline } from '@frameer/clay/fit';
import type { LhFrame } from '../frame';
import { clayHue } from '@frameer/clay/clayHue';
import { OBJECTS, shadowRoom } from './empties';
import { STORIES_A } from './storiesA';
import { STORIES_B } from './storiesB';
import { STORIES_SCIENCE } from './storiesScience';
import type { StoryDraw } from './storyKit';

/** An object the empty states or the ways in drew, standing on a story's hue (it keeps its own greys and its one coral detail). */
const reuse =
  (name: EmptyObject): StoryDraw =>
  (K, f) =>
    OBJECTS[name](K, f);

export const STORY_DRAW: Readonly<Record<StoryObject, StoryDraw>> = {
  ...STORIES_A,
  ...STORIES_B,
  ...STORIES_SCIENCE,
  keys: reuse('keys'),
  tv: reuse('tv'),
  radio: reuse('radio'),
  shelf: reuse('shelf'),
  highlighter: reuse('highlighter'),
  bookStack: reuse('bookStack'),
  gramophone: reuse('gramophone'),
  recordCrate: reuse('recordCrate'),
  tote: reuse('tote'),
  postbox: reuse('postbox'),
  letterbox: reuse('letterbox'),
  folded: reuse('folded'),
  letterCrate: reuse('letterCrate'),
  popcorn: reuse('popcorn'),
  lamp: reuse('lamp'),
  basket: reuse('basket'),
  lens: reuse('lens'),
};

/** What to draw. */
export interface StoryScene {
  object: StoryObject;
  hue: HueName;
  /** 0 to 5: the story's small details. */
  seed: number;
  /** The share of the height the object keeps to, from the top (a scrim darkens the rest); 1 uses the whole box. */
  focus?: number;
  /** Px the object has sunk below its place (the article's cover, as it scrolls). */
  sink?: number;
}

/** Space left around an object, as a share of each side. */
const PAD = 0.1;

const outlines = new Map<string, Outline>();

/** The outline of an object from a still frame; the same for every theme and hue, since the geometry is. */
function outlineFor(f: LhFrame, object: StoryObject, seed: number): Outline {
  const key = `${object}:${seed}`;
  const known = outlines.get(key);
  if (known) return known;
  const flat = clayHue('gray', f.pal, true);
  const outline = outlineOf((K) => STORY_DRAW[object](K, f, { hue: flat, seed }), f.pal);
  outlines.set(key, outline);
  return outline;
}

/** The frame a story is drawn with: still, by day, whatever the clock says. */
const stillFrame = (f: LhFrame): LhFrame => ({ ...f, t: 0, reduced: true, phase: 'day' });

/** The outline plus what the soft shadow adds, which falls away from the sun. */
function withShadow(o: Outline, f: LhFrame): Outline {
  const room = shadowRoom(f);
  return { x0: o.x0 - room.left, x1: o.x1 + room.right, y0: o.y0 - room.above, y1: o.y1 + room.below };
}

/** Draws `scene` on its hue, filling the frame's box. */
export function drawStory(ctx: CanvasRenderingContext2D, frame: LhFrame, scene: StoryScene): void {
  const f = stillFrame(frame);
  const hue = clayHue(scene.hue, f.pal, f.eink);
  // E-ink has one white: the picture sits on a light grey, so the pale objects (paper, glass) still show.
  ctx.fillStyle = f.eink ? f.pal.g[2] : hue.fill;
  ctx.fillRect(0, 0, f.w, f.h);
  const seed = ((scene.seed % 6) + 6) % 6;
  const box = f.h * (scene.focus ?? 1);
  const { ox, oy, s } = fitTo(withShadow(outlineFor(f, scene.object, seed), f), f.w, box, PAD);
  STORY_DRAW[scene.object](clayFor(ctx, ox, oy + (scene.sink ?? 0), s, f), f, { hue, seed });
}
