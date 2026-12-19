/**
 * @file covers.ts
 * @description Generated covers: a quiet pattern for a feed, seeded by its id, for the places a picture would go and there is none. `feedPattern` is pure and deterministic: the same id, hue, size and mode always return the same SVG string. Six families (stripes, waves, dots, arcs, chevrons, squares), each varying scale, angle and density within calm limits. Light and dark paint with the feed hue's fill and stroke variables (so one string serves both themes); e-ink draws 1 px `--ink` strokes and no fills.
 * Used by: ui/FeedPattern (and through it the Cards layout, the dev gallery, and later the feed front page and Today tiles).
 */
import { hueVar, type HueName } from '@frameer/lib/hues';
import { rng, seedOf } from '@/lib/edition/seed';

export const PATTERN_FAMILIES = ['stripes', 'waves', 'dots', 'arcs', 'chevrons', 'squares'] as const;
export type PatternFamily = (typeof PATTERN_FAMILIES)[number];
export type PatternMode = 'light' | 'dark' | 'eink';

export interface FeedPatternOptions {
  hue: HueName;
  width: number;
  height: number;
  mode: PatternMode;
}

/** Number to at most one decimal, so strings stay short and stable. */
const n = (v: number) => String(Math.round(v * 10) / 10);
const between = (r: () => number, lo: number, hi: number) => lo + r() * (hi - lo);

/** Which family a feed gets. */
export function patternFamily(feedId: string | string): PatternFamily {
  const r = rng(seedOf(`feed:${feedId}`));
  return PATTERN_FAMILIES[Math.floor(r() * PATTERN_FAMILIES.length)];
}

interface Draw {
  shapes: string;
  /** Dots and squares are solid in light and dark, outlined in e-ink. */
  filled: boolean;
}

function stripes(r: () => number, w: number, h: number): Draw {
  const angle = Math.round(between(r, 20, 60)) * (r() < 0.5 ? 1 : -1);
  const gap = Math.round(between(r, 9, 16));
  const d = Math.hypot(w, h);
  let lines = '';
  for (let x = -d / 2; x <= d / 2; x += gap) lines += `<line x1="${n(x)}" y1="${n(-d / 2)}" x2="${n(x)}" y2="${n(d / 2)}"/>`;
  return { shapes: `<g transform="translate(${n(w / 2)} ${n(h / 2)}) rotate(${angle})" stroke-width="${n(between(r, 2, 4))}">${lines}</g>`, filled: false };
}

function waves(r: () => number, w: number, h: number): Draw {
  const gap = Math.round(between(r, 12, 18));
  const amp = between(r, 3, 6);
  const wl = Math.round(between(r, 28, 48));
  const count = Math.ceil(w / wl) + 1;
  let paths = '';
  for (let y = gap / 2; y < h + gap; y += gap) {
    let d = `M0 ${n(y)}Q${n(wl / 4)} ${n(y - amp * 2)} ${n(wl / 2)} ${n(y)}`;
    for (let i = 1; i < count * 2; i++) d += `T${n((wl / 2) * (i + 1))} ${n(y)}`;
    paths += `<path d="${d}"/>`;
  }
  return { shapes: `<g stroke-width="${n(between(r, 1.6, 2.8))}" stroke-linecap="round">${paths}</g>`, filled: false };
}

function dots(r: () => number, w: number, h: number): Draw {
  const gap = Math.round(between(r, 12, 18));
  const rad = between(r, 1.6, 3);
  const stagger = r() < 0.5;
  let c = '';
  let row = 0;
  for (let y = gap / 2; y < h + gap; y += gap, row++) {
    for (let x = stagger && row % 2 ? gap : gap / 2; x < w + gap; x += gap) c += `<circle cx="${n(x)}" cy="${n(y)}" r="${n(rad)}"/>`;
  }
  return { shapes: `<g>${c}</g>`, filled: true };
}

function arcs(r: () => number, w: number, h: number): Draw {
  const cx = r() < 0.5 ? 0 : w;
  const cy = r() < 0.5 ? 0 : h;
  const step = Math.round(between(r, 10, 16));
  let c = '';
  for (let rad = step; rad < Math.hypot(w, h); rad += step) c += `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(rad)}"/>`;
  return { shapes: `<g stroke-width="${n(between(r, 1.6, 3))}">${c}</g>`, filled: false };
}

function chevrons(r: () => number, w: number, h: number): Draw {
  const step = Math.round(between(r, 14, 22));
  const rise = between(r, 6, 10);
  const gap = Math.round(between(r, 12, 18));
  let paths = '';
  for (let y = gap / 2; y < h + gap; y += gap) {
    let d = `M0 ${n(y)}`;
    for (let x = 0, up = true; x < w + step; x += step, up = !up) d += `L${n(x + step)} ${n(up ? y - rise : y)}`;
    paths += `<path d="${d}"/>`;
  }
  return { shapes: `<g stroke-width="${n(between(r, 1.6, 2.8))}" stroke-linejoin="round">${paths}</g>`, filled: false };
}

function squares(r: () => number, w: number, h: number): Draw {
  const size = Math.round(between(r, 10, 16));
  const gap = size + Math.round(between(r, 4, 8));
  const shift = Math.round(gap / 2);
  let rects = '';
  let row = 0;
  for (let y = 4; y < h + gap; y += gap, row++) {
    for (let x = row % 2 ? shift : 0; x < w + gap; x += gap) rects += `<rect x="${n(x)}" y="${n(y)}" width="${size}" height="${size}" rx="2"/>`;
  }
  return { shapes: `<g stroke-width="${n(between(r, 1.4, 2.4))}">${rects}</g>`, filled: true };
}

const DRAW: Record<PatternFamily, (r: () => number, w: number, h: number) => Draw> = { stripes, waves, dots, arcs, chevrons, squares };

/**
 * The pattern as an SVG string (decorative: aria-hidden, `preserveAspectRatio="xMidYMid slice"`, no fixed size so it fills its slot).
 * Deterministic: seeded by `rng(seedOf('feed:' + feedId))`.
 */
export function feedPattern(feedId: string | string, { hue, width, height, mode }: FeedPatternOptions): string {
  const r = rng(seedOf(`feed:${feedId}`));
  const family = PATTERN_FAMILIES[Math.floor(r() * PATTERN_FAMILIES.length)];
  const { shapes, filled } = DRAW[family](r, width, height);
  const open = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n(width)} ${n(height)}" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false" data-family="${family}">`;
  if (mode === 'eink') {
    // Two inks, 1 px outlines, no fills: the dots and squares are outlined, not solid.
    return `${open}<g fill="none" stroke="var(--ink)" stroke-width="1">${shapes.replace(/ stroke-width="[\d.]+"/g, ' vector-effect="non-scaling-stroke"')}</g></svg>`;
  }
  const fill = hueVar(hue, 'fill');
  const stroke = hueVar(hue, 'stroke');
  const alpha = mode === 'dark' ? 0.5 : 0.6;
  const paint = filled ? `fill="${stroke}" stroke="none"` : `fill="none" stroke="${stroke}"`;
  return `${open}<rect width="${n(width)}" height="${n(height)}" fill="${fill}"/><g ${paint} opacity="${alpha}">${shapes}</g></svg>`;
}
