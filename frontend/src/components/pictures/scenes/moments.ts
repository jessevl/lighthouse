/**
 * @file moments.ts
 * @description Two small moments as clay objects: three keycaps for the keyboard shortcuts (j, k and the space bar; one pressed now and then) and the lighthouse unlit for "That didn't load".
 *
 * Used by: scenes/empties.
 */
import { lighthouse } from '../draw';
import type { SceneDraw } from './emptiesFeeds';

/** Keycaps in a row: j, k and the space bar. One cap sinks every 0.9 s while the picture is awake. */
const keycaps: SceneDraw = (K, f) => {
  const G = K.pal.g;
  const press = f.reduced ? -1 : Math.floor(f.t / 900) % 5;
  K.shadow(0, 0, 0, 1.4, 0.16);
  K.box(-1.4, -0.5, 0, 2.8, 1.0, 0.12, G[4]);
  const caps: readonly (readonly [string, number, number, number])[] = [
    ['j', -0.95, 0, 0.7],
    ['k', -0.15, 0, 0.7],
    ['', 0.88, 0, 1.2],
  ];
  caps.forEach(([ch, x, y, w], i) => {
    const dz = press === i ? -0.05 : 0;
    K.box(x - w / 2, y - 0.3, 0.12 + dz, w, 0.6, 0.22, G[1]);
    if (!ch) return;
    const [lx, ly] = K.p(x, y, 0.35 + dz);
    K.c.fillStyle = G[6];
    K.c.font = `600 ${Math.max(8, 0.4 * K.s)}px Geist, sans-serif`;
    K.c.textAlign = 'center';
    K.c.fillText(ch, lx, ly + 0.08 * K.s);
    K.c.textAlign = 'start';
  });
};

/** The lighthouse with its lamp out, or lit again (`lightlit`, the moment after "Try again"). */
const lighthouseWith =
  (lit: boolean): SceneDraw =>
  (K, f) => {
    K.shadow(0, 0, 0, 1.0, 0.18);
    lighthouse(K, { lit, eink: f.eink });
  };

export const MOMENT_OBJECTS = { keycaps, lightout: lighthouseWith(false), lightlit: lighthouseWith(true) } satisfies Record<string, SceneDraw>;
