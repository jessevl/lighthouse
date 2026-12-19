/**
 * @file LhClay.test.tsx
 * @description Lighthouse's clay canvas keeps its rules: on e-ink the picture is one still frame (no loop, no lean, the draw gets t 0, reduced and eink); elsewhere a live picture plays for 14 s and then rests on its finished frame, and the pointer wakes it again. Frameer's canvas is replaced by a recorder, because jsdom has no 2D context.
 */
import { act, fireEvent, render as renderNow } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClayDraw, ClayFrame } from '@frameer/clay/ClayCanvas';
import { useSettingsStore } from '@/stores/settings';
import { LhClay, REST_AFTER_MS } from './LhClay';
import type { LhDraw } from './frame';

interface Seen {
  live: boolean | undefined;
  alive: boolean | undefined;
  draw: ClayDraw;
}
const seen: Seen[] = [];

vi.mock('@frameer/clay/ClayCanvas', () => ({
  ClayCanvas: ({ draw, live, alive }: Seen) => {
    seen.push({ draw, live, alive });
    return <canvas data-testid="canvas" aria-hidden="true" />;
  },
}));

const frame = (over: Partial<ClayFrame> = {}): ClayFrame => ({
  w: 168,
  h: 120,
  t: 4200,
  now: 4200,
  reduced: false,
  pal: { g: ['#fff', '#fff', '#fff', '#fff', '#fff', '#fff', '#fff', '#fff', '#fff'], coral: '#f00', coralLight: '#f88', coralDeep: '#a00', shade: '0,0,0', warm: '0,0,0', top: 0.4, side: 0.1, dark: false },
  ...over,
});

/** The canvas is put in after the first paint, one frame per picture: let that happen. */
const render = (ui: React.ReactElement) => {
  const out = renderNow(ui);
  act(() => {
    vi.advanceTimersByTime(50);
  });
  return out;
};

/** The picture asks the browser whether it is near the view; the test answers. */
let near = true;
let watchers: Array<(entries: Array<{ isIntersecting: boolean }>) => void> = [];
class FakeObserver {
  constructor(private cb: (entries: Array<{ isIntersecting: boolean }>) => void) {}
  observe() {
    watchers.push(this.cb);
    if (near) this.cb([{ isIntersecting: true }]);
  }
  disconnect() {}
}

const last = () => seen[seen.length - 1] as Seen;

describe('LhClay', () => {
  beforeEach(() => {
    seen.length = 0;
    near = true;
    watchers = [];
    vi.stubGlobal('IntersectionObserver', FakeObserver);
    vi.useFakeTimers();
    useSettingsStore.setState({ einkMode: false });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    useSettingsStore.setState({ einkMode: false });
  });

  it('draws the canvas after the first paint, not in the frame that mounts it', () => {
    const { queryByTestId } = renderNow(<LhClay draw={() => undefined} />);
    expect(queryByTestId('canvas')).toBeNull();
    act(() => {
      vi.advanceTimersByTime(50);
    });
    expect(queryByTestId('canvas')).not.toBeNull();
  });

  it('draws nothing for a picture below the fold until it comes near the view', () => {
    near = false;
    const { container } = render(<LhClay draw={vi.fn() as unknown as LhDraw} />);
    expect(container.querySelector('canvas')).toBeNull();
    act(() => {
      watchers.forEach((w) => w([{ isIntersecting: true }]));
      vi.advanceTimersByTime(50);
    });
    expect(container.querySelector('canvas')).not.toBeNull();
  });

  it('runs a live picture while awake, then rests after 14 s', () => {
    render(<LhClay draw={() => undefined} live />);
    expect(last().live).toBe(true);
    act(() => {
      vi.advanceTimersByTime(REST_AFTER_MS + 10);
    });
    expect(last().live).toBe(false);
  });

  it('wakes a resting picture when the pointer arrives', () => {
    const { container } = render(<LhClay draw={() => undefined} live />);
    act(() => {
      vi.advanceTimersByTime(REST_AFTER_MS + 10);
    });
    expect(last().live).toBe(false);
    fireEvent.pointerEnter(container.firstElementChild as Element);
    expect(last().live).toBe(true);
    act(() => {
      vi.advanceTimersByTime(REST_AFTER_MS + 10);
    });
    expect(last().live).toBe(false);
  });

  it('stays awake while a caller says it is active', () => {
    render(<LhClay draw={() => undefined} live active />);
    act(() => {
      vi.advanceTimersByTime(REST_AFTER_MS * 3);
    });
    expect(last().live).toBe(true);
  });

  it('draws a resting live picture at its finished frame, with the hour and the season', () => {
    const draw = vi.fn<LhDraw>();
    render(<LhClay draw={draw} live />);
    last().draw({} as CanvasRenderingContext2D, frame());
    expect(draw.mock.calls[0]?.[1]).toMatchObject({ t: 4200, reduced: false, eink: false });
    act(() => {
      vi.advanceTimersByTime(REST_AFTER_MS + 10);
    });
    last().draw({} as CanvasRenderingContext2D, frame());
    const f = draw.mock.calls[1]?.[1];
    expect(f).toMatchObject({ t: 0, reduced: true, eink: false });
    expect(['morning', 'day', 'evening', 'night']).toContain(f?.phase);
    expect(['spring', 'summer', 'autumn', 'winter']).toContain(f?.season);
  });

  it('is one still frame on e-ink: not live, not alive, drawn at t 0 and reduced', () => {
    useSettingsStore.setState({ einkMode: true });
    const draw = vi.fn<LhDraw>();
    render(<LhClay draw={draw} live active />);
    expect(last().live).toBe(false);
    expect(last().alive).toBe(false);
    last().draw({} as CanvasRenderingContext2D, frame());
    expect(draw.mock.calls[0]?.[1]).toMatchObject({ t: 0, reduced: true, eink: true });
  });

  it('reduces the finished e-ink frame to the two inks', () => {
    useSettingsStore.setState({ einkMode: true });
    const data = new Uint8ClampedArray([200, 120, 40, 255, 20, 20, 20, 255]);
    const put = vi.fn();
    const ctx = { canvas: { width: 2, height: 1 }, getImageData: () => ({ data }), putImageData: put } as unknown as CanvasRenderingContext2D;
    render(<LhClay draw={vi.fn<LhDraw>()} />);
    last().draw(ctx, frame());
    expect(put).toHaveBeenCalledTimes(1);
    for (let i = 0; i < data.length; i += 4) expect([0, 0x9a, 255]).toContain(data[i]);
  });

  it('keeps a picture that is not live on real time, so events can play', () => {
    const draw = vi.fn<LhDraw>();
    render(<LhClay draw={draw} />);
    last().draw({} as CanvasRenderingContext2D, frame());
    expect(draw.mock.calls[0]?.[1]).toMatchObject({ t: 4200, reduced: false });
    expect(last().alive).toBe(true);
  });
});
