/**
 * @file radioDesk.test.ts
 * @description The radio desk's model: playing only for an episode, the needle at the episode's place (or where the next one was left), up to six cassettes in their show's hue with a flag for the ones saved, up to eight letters, the events the desk plays, and what a press on the radio does.
 */
import { describe, expect, it } from 'vitest';
import type { QueueItem } from '@/types/api';
import { MAX_LETTERS, MAX_TAPES, radioDeskEvents, radioDeskModel, radioPress } from './radioDesk';

const item = (id: string, o: Partial<QueueItem> & { feed?: number; fraction?: number } = {}): QueueItem =>
  ({
    id,
    queue: 'up_next',
    kind: o.kind ?? 'episode',
    entry_id: o.entry_id === undefined ? String(Number(id) * 10) : o.entry_id,
    ref: '',
    title: `T${id}`,
    position: Number(id),
    added_at: 0,
    entry: { id: String(Number(id) * 10), feed_id: o.feed !== undefined ? String(o.feed) : id, progress: o.fraction ? { fraction: o.fraction } : null },
  }) as unknown as QueueItem;

const idle = { kind: null, playing: false, position: 0, duration: 0 } as const;
const base = { player: idle, upNext: [] as QueueItem[], downloaded: new Set<string>(), newCount: 0, hueOf: (id: string) => (Number(id) % 2 ? ('blue' as const) : ('green' as const)) };

describe('radioDeskModel', () => {
  it('plays only for an episode', () => {
    expect(radioDeskModel({ ...base, player: { kind: 'episode', playing: true, position: 10, duration: 100 } }).playing).toBe(true);
    expect(radioDeskModel({ ...base, player: { kind: 'story', playing: true, position: 10, duration: 100 } }).playing).toBe(false);
    expect(radioDeskModel({ ...base, player: { kind: 'episode', playing: false, position: 10, duration: 100 } }).playing).toBe(false);
  });

  it('puts the needle at the episode, rounded to a whole percent, and clamps it', () => {
    expect(radioDeskModel({ ...base, player: { kind: 'episode', playing: true, position: 333, duration: 1000 } }).pct).toBe(0.33);
    expect(radioDeskModel({ ...base, player: { kind: 'episode', playing: true, position: 2000, duration: 1000 } }).pct).toBe(1);
  });

  it('with nothing loaded, rests the needle where the first episode was left', () => {
    expect(radioDeskModel({ ...base, upNext: [item('1', { kind: 'story' }), item('2', { fraction: 0.4 })] }).pct).toBe(0.4);
    expect(radioDeskModel(base).pct).toBe(0);
  });

  it('stands at most six cassettes in the hue of their show, white-labelled when saved', () => {
    const upNext = Array.from({ length: 9 }, (_, i) => item(String(i + 1)));
    const m = radioDeskModel({ ...base, upNext, downloaded: new Set(['10', '30', '90']) });
    expect(m.tapes).toHaveLength(MAX_TAPES);
    expect(m.tapes.map((t) => t.hue)).toEqual(['blue', 'green', 'blue', 'green', 'blue', 'green']);
    expect(m.tapes.map((t) => t.downloaded)).toEqual([true, false, true, false, false, false]);
  });

  it('never labels a story as saved', () => {
    const m = radioDeskModel({ ...base, upNext: [item('1', { kind: 'story', entry_id: '10' })], downloaded: new Set(['10']) });
    expect(m.tapes[0]?.downloaded).toBe(false);
  });

  it('caps the letters at eight', () => {
    expect(radioDeskModel({ ...base, newCount: 3 }).letters).toBe(3);
    expect(radioDeskModel({ ...base, newCount: 40 }).letters).toBe(MAX_LETTERS);
    expect(radioDeskModel({ ...base, newCount: -2 }).letters).toBe(0);
  });
});

describe('radioDeskEvents', () => {
  it('slides a cassette in when the front one changes, and drops letters when they grow', () => {
    const a = radioDeskModel({ ...base, upNext: [item('1'), item('2')], newCount: 2 });
    const b = radioDeskModel({ ...base, upNext: [item('3'), item('1')], newCount: 5 });
    expect(radioDeskEvents(a, b)).toEqual({ tape: true, letter: true });
    expect(radioDeskEvents(a, a)).toEqual({ tape: false, letter: false });
    expect(radioDeskEvents(b, a).letter).toBe(false);
  });
  it('does not slide on the first cassette', () => {
    expect(radioDeskEvents(radioDeskModel(base), radioDeskModel({ ...base, upNext: [item('1')] })).tape).toBe(false);
  });
});

describe('radioPress', () => {
  it('pauses or resumes what is loaded', () => {
    expect(radioPress(true, [item('1')])).toEqual({ do: 'toggle' });
  });
  it('else plays the first episode of Up next, skipping stories and unsaved items', () => {
    expect(radioPress(false, [item('tmp:1'), item('2', { kind: 'story' }), item('3')])).toEqual({ do: 'play', itemId: '3' });
  });
  it('does nothing with an empty queue', () => {
    expect(radioPress(false, [])).toBeNull();
  });
});
