/**
 * @file objectsEdition.ts
 * @description The picture of Today when it cannot bind: yesterday's bundle, tied and still, beside a dashed place where today's would go. A place object like the empty states', so the empty state draws it with the same fit, shadow room and e-ink rules.
 *
 * Used by: scenes/empties.
 */
import { clayFor } from '../draw';
import { bundle, sheetFootprint } from './bundle';
import type { SceneDraw } from './emptiesFeeds';

const bindOffline: SceneDraw = (K, f) => {
  const g = K.pal.g;
  // Where today's bundle would stand: a dashed outline, no fill.
  K.c.save();
  K.c.setLineDash([4, 4]);
  K.path(sheetFootprint(1.45, 0.4));
  K.c.strokeStyle = g[4];
  K.c.lineWidth = 1.2;
  K.c.stroke();
  K.c.restore();
  // Yesterday's bundle, tied.
  K.c.globalAlpha = 0.85;
  const [ox, oy] = K.p(-0.7, -0.2, 0);
  bundle(clayFor(K.c, ox, oy, K.s, f), f, 8, 1, true);
  K.c.globalAlpha = 1;
};

export const EDITION_OBJECTS = { bindOffline } satisfies Record<string, SceneDraw>;
