/**
 * @file Pictures.tsx
 * @description The clay pictures' canvases, all drawn through LhClay so e-ink, the 14 s rest, the hour and the season apply to every one. This module and everything it draws with (Frameer's clay kit, the scenes) is one lazy chunk; features place pictures through LazyPictures and never import this file.
 *
 * Used by: LazyPictures (the only importer).
 */
import { useCallback, useRef, useState, type PointerEvent } from 'react';
import type { HueName } from '@frameer/lib/hues';
import type { EmptyObject } from '@/lib/pictures/emptyScenes';
import { objectFor, seedOf, type StoryObject, type StoryRef } from '@/lib/pictures/topics';
import { LhClay } from './LhClay';
import type { LhDraw } from './frame';
import { drawEmpty, movesWhileAwake } from './scenes/empties';
import { drawStory } from './scenes/stories';
import type { BundleKind } from './scenes/bundle';
import { drawBook, drawBundle, drawParcel } from './scenes/editionScenes';
import type { EditionKind } from '@/lib/edition/types';
import { coastLight } from '@/lib/pictures/coastLight';
import type { HeldBoat } from '@/lib/pictures/coastBoats';
import type { BeamAim } from '@/lib/pictures/coastSky';
import type { DayStack } from '@/lib/pictures/weekStacks';
import { drawCoast } from './scenes/coast';
import { drawWeekStacks } from './scenes/weekStacks';
import { bookDeskEvents, type BookDeskModel } from '@/lib/pictures/bookDesk';
import { drawBookDesk, type DeskEvents } from './scenes/bookDesk';
import { newDeskLive, type Hit } from './scenes/vignette';
import { jarDrops } from '@/lib/pictures/jar';
import { drawJar } from './scenes/jar';
import { drawLightsOut } from './scenes/lightsOut';
import { radioDeskEvents, type RadioDeskModel } from '@/lib/pictures/radioDesk';
import { drawRadioDesk, type RadioEvents } from './scenes/radioDesk';
import { drawHandoff } from './scenes/handoff';
import { cinemaEvents, type CinemaModel } from '@/lib/pictures/cinema';
import { drawCinema, type CinemaEvents } from './scenes/cinema';
import { drawEndSet } from './scenes/endSet';
import { pigeonholeEvent, type PigeonholeModel } from '@/lib/pictures/pigeonholes';
import { drawPigeonholes, type PigeonholeEvents } from './scenes/pigeonholes';

/** An empty state's object, filling its slot. `wake` replays its idle movement (the card around it was hovered or focused). */
export function EmptyCanvas({ scene, wake }: { scene: EmptyObject; wake?: number }) {
  const draw = useCallback<LhDraw>((ctx, f) => drawEmpty(ctx, f, scene), [scene]);
  return <LhClay draw={draw} live={movesWhileAwake(scene)} wake={wake} />;
}

/** A story's object on its feed's hue, filling its box. It is one still frame: a list of stories does not move. */
export function StoryCanvas({ story, hue, object: given, focus, sink }: { story: StoryRef; hue: HueName; object?: StoryObject; focus?: number; sink?: number }) {
  // The topic words and the pick live in this chunk too, so none of them weigh on the entry chunk.
  const object = given ?? objectFor(story);
  const seed = seedOf(story.id);
  const draw = useCallback<LhDraw>((ctx, f) => drawStory(ctx, f, { object, hue, seed, focus, sink }), [object, hue, seed, focus, sink]);
  return <LhClay draw={draw} alive={false} />;
}

/** The open book of the Quote page, with its highlight in `hue`. One still frame. */
export function BookCanvas({ hue }: { hue: HueName }) {
  const draw = useCallback<LhDraw>((ctx, f) => drawBook(ctx, f, hue), [hue]);
  return <LhClay draw={draw} alive={false} version={hue} />;
}

/** The bundle that forms while Today binds: it plays through, then rests tied (reduced motion and e-ink show it tied at once). */
export function BundleCanvas({ kind }: { kind: BundleKind }) {
  const draw = useCallback<LhDraw>((ctx, f) => drawBundle(ctx, f, kind), [kind]);
  return <LhClay draw={draw} live alive={false} version={kind} />;
}

/** The parcel on What's new's pill. One still frame. */
export function ParcelCanvas() {
  const draw = useCallback<LhDraw>((ctx, f) => drawParcel(ctx, f), []);
  return <LhClay draw={draw} alive={false} />;
}

/** How often a moving pointer wakes the coast again, so a long sweep of the hand is one wake and not a hundred. */
const WAKE_EVERY_MS = 500;

/**
 * The end page's coast. While the pointer is over it the lamp is lit and its beam turns toward the pointer; when the pointer leaves the beam eases back. Moving the pointer wakes the picture, so its clouds, gull and sweep play again for 14 s (the rest rule). Reduced motion and e-ink never follow the pointer.
 */
export function CoastCanvas({ kind, held }: { kind: EditionKind | undefined; held: readonly HeldBoat[] }) {
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const beam = useRef<BeamAim>({ x: 0, y: 0, lit: 0 });
  const wokeAt = useRef(0);
  const [wake, setWake] = useState(0);
  const awaken = (): void => {
    const now = performance.now();
    if (now - wokeAt.current < WAKE_EVERY_MS) return;
    wokeAt.current = now;
    setWake((n) => n + 1);
  };
  const draw = useCallback<LhDraw>(
    (ctx, f) => {
      const now = new Date();
      const light = coastLight(kind, now, Intl.DateTimeFormat().resolvedOptions().timeZone ?? '');
      return drawCoast(ctx, f, { light, held, pointer: pointer.current, beam });
    },
    [kind, held],
  );
  return (
    <span
      className="lh-coast"
      onPointerMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        pointer.current = { x: e.clientX - r.left, y: e.clientY - r.top };
        awaken();
      }}
      onPointerLeave={() => {
        pointer.current = null;
        wokeAt.current = 0;
        awaken();
      }}
    >
      <LhClay draw={draw} live alive={false} version={held} wake={wake} />
    </span>
  );
}

/** The reading week as seven stacks of paper. One still frame. */
export function WeekCanvas({ days }: { days: readonly DayStack[] }) {
  const draw = useCallback<LhDraw>((ctx, f) => drawWeekStacks(ctx, f, days), [days]);
  return <LhClay draw={draw} alive={false} version={days} />;
}

/**
 * The reading desk. The picture follows the pointer (the lamp's head turns, a spine under it tips forward) and wakes while it moves (the rest rule). A press on the open book calls `onRead`, as the Continue button beside it does; a press on the lamp switches it. A page turns when the progress rises and a finished book slides into the case. Reduced motion and e-ink draw it still, with every event finished.
 */
export function BookDeskCanvas({ model, fetching, onRead }: { model: BookDeskModel; fetching: boolean; onRead: () => void }) {
  const live = useRef(newDeskLive());
  const events = useRef<DeskEvents>({ turnAt: -1e9, spineAt: -1e9, pileAt: -1e9 });
  const shown = useRef(model);
  const wokeAt = useRef(0);
  const [wake, setWake] = useState(0);
  const awaken = (): void => {
    const now = performance.now();
    if (now - wokeAt.current < WAKE_EVERY_MS) return;
    wokeAt.current = now;
    setWake((n) => n + 1);
  };
  const draw = useCallback<LhDraw>(
    (ctx, f) => {
      if (shown.current !== model) {
        const e = bookDeskEvents(shown.current, model);
        if (e.turn) events.current.turnAt = f.now;
        if (e.spine) events.current.spineAt = f.now;
        if (e.pile) events.current.pileAt = f.now;
        shown.current = model;
      }
      return drawBookDesk(ctx, f, model, live.current, events.current, { fetching });
    },
    [model, fetching],
  );
  const hitAt = (e: PointerEvent<HTMLElement>): { kind: Hit['kind']; x: number; y: number } | null => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    const hit = live.current.hits.filter((h) => Math.hypot(h.x - x, h.y - y) < h.r).sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];
    return hit ? { kind: hit.kind, x, y } : null;
  };
  return (
    <span
      className="lh-desk"
      onPointerMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        live.current.pointer = { x: e.clientX - r.left, y: e.clientY - r.top };
        e.currentTarget.style.cursor = hitAt(e) ? 'pointer' : '';
        awaken();
      }}
      onPointerLeave={() => {
        live.current.pointer = null;
        wokeAt.current = 0;
        awaken();
      }}
      onPointerUp={(e) => {
        const hit = hitAt(e);
        if (hit?.kind === 'lamp') {
          live.current.lampFlip = !live.current.lampFlip;
          setWake((n) => n + 1);
        } else if (hit?.kind === 'book') onRead();
      }}
    >
      <LhClay draw={draw} live alive={false} version={[model.cur?.pct, model.filled.length, model.want, model.todayMinutes, model.slots, fetching].join('|')} wake={wake} />
    </span>
  );
}

/** The highlight jar: a slip for each highlight, in its colour. A slip drops in when a highlight is added; the first fill and a still frame show the jar as it is. */
export function JarCanvas({ slips }: { slips: readonly HueName[] }) {
  const shown = useRef(slips.length);
  const dropAt = useRef(-1e9);
  const draw = useCallback<LhDraw>(
    (ctx, f) => {
      if (jarDrops(shown.current, slips.length)) dropAt.current = f.now;
      shown.current = slips.length;
      return drawJar(ctx, f, slips, dropAt.current);
    },
    [slips],
  );
  return <LhClay draw={draw} alive={false} version={slips.join('|')} />;
}

/** The Lights out vignette. `closedAt` (a `performance.now()` time) starts the lamp going out; null while reading. */
export function LightsOutCanvas({ closedAt }: { closedAt: number | null }) {
  const draw = useCallback<LhDraw>((ctx, f) => drawLightsOut(ctx, f, closedAt), [closedAt]);
  return <LhClay draw={draw} alive={false} version={closedAt} />;
}

/** The handoff moment: a book crosses from a phone to an e-reader once, when the toast appears. */
export function HandoffCanvas() {
  const startedAt = useRef<number | null>(null);
  const draw = useCallback<LhDraw>((ctx, f) => {
    startedAt.current ??= f.now;
    return drawHandoff(ctx, f, startedAt.current);
  }, []);
  return <LhClay draw={draw} alive={false} />;
}

/**
 * The radio desk. The picture follows the pointer (the cassette under it lifts) and wakes while it moves (the rest rule). A press on the radio calls onPress, as the real play button beside it does. Cassettes slide in and letters drop in when the queue or New changes. Reduced motion and e-ink draw it still, with every event finished.
 */
export function RadioDeskCanvas({ model, onPress }: { model: RadioDeskModel; onPress: () => void }) {
  const live = useRef(newDeskLive());
  const events = useRef<RadioEvents>({ tapeAt: -1e9, letterAt: -1e9 });
  const shown = useRef(model);
  const wokeAt = useRef(0);
  const [wake, setWake] = useState(0);
  const awaken = (): void => {
    const now = performance.now();
    if (now - wokeAt.current < WAKE_EVERY_MS) return;
    wokeAt.current = now;
    setWake((n) => n + 1);
  };
  const draw = useCallback<LhDraw>(
    (ctx, f) => {
      if (shown.current !== model) {
        const e = radioDeskEvents(shown.current, model);
        if (e.tape) events.current.tapeAt = f.now;
        if (e.letter) events.current.letterAt = f.now;
        shown.current = model;
      }
      return drawRadioDesk(ctx, f, model, live.current, events.current);
    },
    [model],
  );
  const onRadio = (e: PointerEvent<HTMLElement>): boolean => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    return live.current.hits.some((h) => h.kind === 'radio' && Math.hypot(h.x - x, h.y - y) < h.r);
  };
  return (
    <span
      className="lh-desk"
      onPointerMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        live.current.pointer = { x: e.clientX - r.left, y: e.clientY - r.top };
        e.currentTarget.style.cursor = onRadio(e) ? 'pointer' : '';
        awaken();
      }}
      onPointerLeave={() => {
        live.current.pointer = null;
        wokeAt.current = 0;
        awaken();
      }}
      onPointerUp={(e) => {
        if (onRadio(e)) onPress();
      }}
    >
      <LhClay draw={draw} live alive={false} version={[model.playing, model.pct, model.letters, model.tapes.map((t) => t.id + t.hue + String(t.downloaded)).join(',')].join('|')} wake={wake} />
    </span>
  );
}

/**
 * The little cinema. The picture follows the pointer (the lamp's head turns) and wakes while it moves (the rest rule). A press on the screen or the projector calls onPress, as the real play button beside it does; a press on the lamp switches it. A can drops on the stack and tickets drop on the pile when Watch later or New grows. Reduced motion and e-ink draw it still, with every event finished.
 */
export function CinemaCanvas({ model, onPress }: { model: CinemaModel; onPress: () => void }) {
  const live = useRef(newDeskLive());
  const events = useRef<CinemaEvents>({ canAt: -1e9, ticketAt: -1e9 });
  const shown = useRef(model);
  const wokeAt = useRef(0);
  const [wake, setWake] = useState(0);
  const awaken = (): void => {
    const now = performance.now();
    if (now - wokeAt.current < WAKE_EVERY_MS) return;
    wokeAt.current = now;
    setWake((n) => n + 1);
  };
  const draw = useCallback<LhDraw>(
    (ctx, f) => {
      if (shown.current !== model) {
        const e = cinemaEvents(shown.current, model);
        if (e.can) events.current.canAt = f.now;
        if (e.ticket) events.current.ticketAt = f.now;
        shown.current = model;
      }
      return drawCinema(ctx, f, model, live.current, events.current);
    },
    [model],
  );
  const hitAt = (e: PointerEvent<HTMLElement>): Hit['kind'] | null => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    const hit = live.current.hits.filter((h) => Math.hypot(h.x - x, h.y - y) < h.r).sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];
    return hit?.kind ?? null;
  };
  return (
    <span
      className="lh-desk"
      onPointerMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        live.current.pointer = { x: e.clientX - r.left, y: e.clientY - r.top };
        e.currentTarget.style.cursor = hitAt(e) ? 'pointer' : '';
        awaken();
      }}
      onPointerLeave={() => {
        live.current.pointer = null;
        wokeAt.current = 0;
        awaken();
      }}
      onPointerUp={(e) => {
        const kind = hitAt(e);
        if (kind === 'lamp') {
          live.current.lampFlip = !live.current.lampFlip;
          setWake((n) => n + 1);
        } else if (kind === 'screen') onPress();
      }}
    >
      <LhClay draw={draw} live alive={false} version={[model.loaded, model.playing, model.pct, model.tickets, model.hue, model.cans.join(',')].join('|')} wake={wake} />
    </span>
  );
}

/** The set at the end of a video: it glows while a next video waits. One still frame; the dark palette comes from the card around it. */
export function EndSetCanvas({ next }: { next: boolean }) {
  const draw = useCallback<LhDraw>((ctx, f) => drawEndSet(ctx, f, next), [next]);
  return <LhClay draw={draw} alive={false} version={next} />;
}

/** The pigeonholes: a cabinet with an envelope for each site in each folder. An envelope flies into the folder that gains a site; the picture then rests. One still frame under reduced motion and e-ink. */
export function PigeonholeCanvas({ model }: { model: PigeonholeModel }) {
  const events = useRef<PigeonholeEvents>({ at: -1e9, target: -1 });
  const shown = useRef(model);
  const draw = useCallback<LhDraw>(
    (ctx, f) => {
      if (shown.current !== model) {
        const target = pigeonholeEvent(shown.current, model);
        if (target >= 0) events.current = { at: f.now, target };
        shown.current = model;
      }
      return drawPigeonholes(ctx, f, model, events.current);
    },
    [model],
  );
  return <LhClay draw={draw} live alive={false} version={model.cubbies.map((c) => c.id + c.hue + c.envelopes).join(',')} />;
}
