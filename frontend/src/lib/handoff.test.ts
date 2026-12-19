import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const putEntryProgress = vi.fn(() => Promise.resolve());
const getEntryProgress = vi.fn();
let offline = false;
vi.mock('@/api/client', () => ({
  api: {
    isAuthenticated: () => true,
    putEntryProgress: (...a: unknown[]) => (putEntryProgress as (...x: unknown[]) => unknown)(...a),
    getEntryProgress: (...a: unknown[]) => getEntryProgress(...a),
  },
}));
vi.mock('@/hooks/useEffectiveOfflineState', () => ({
  getEffectiveOfflineStateSnapshot: () => ({ effectiveOffline: offline }),
}));

import { articleBlocks, flushPushes, handoffMessage, pullHandoff, resetHandoff, shouldOfferHandoff } from './handoff';
import { getStoryProgress, saveStoryProgress, type StoryProgress } from './story-progress';

const local = (over: Partial<StoryProgress> = {}): StoryProgress => ({
  id: '1', fraction: 0, updatedAt: 1000, title: 'T', feedId: '1', feedTitle: 'F', readingTime: 5,
  remote: { deviceName: 'your phone', at: 2000, fraction: 0.4, paragraph: 13 },
  ...over,
});

describe('shouldOfferHandoff', () => {
  it('offers a newer place that is well ahead', () => {
    expect(shouldOfferHandoff(local())).toBe(true);
  });
  it('needs a remote record', () => {
    expect(shouldOfferHandoff(null)).toBe(false);
    expect(shouldOfferHandoff(local({ remote: undefined }))).toBe(false);
  });
  it('wants the remote to be started, newer, and more than 0.05 ahead', () => {
    expect(shouldOfferHandoff(local({ remote: { deviceName: 'x', at: 2000, fraction: 0.04, paragraph: null } }))).toBe(false);
    expect(shouldOfferHandoff(local({ updatedAt: 3000 }))).toBe(false);
    expect(shouldOfferHandoff(local({ fraction: 0.36 }))).toBe(false);
    expect(shouldOfferHandoff(local({ fraction: 0.34 }))).toBe(true);
  });
  it('shows once per pull', () => {
    expect(shouldOfferHandoff(local(), 2000)).toBe(false);
    expect(shouldOfferHandoff(local({ remote: { deviceName: 'x', at: 5000, fraction: 0.5, paragraph: null } }), 2000)).toBe(true);
  });
});

describe('handoffMessage', () => {
  it('names the paragraph, the device and the time', () => {
    const at = new Date(2026, 2, 14, 8, 12).getTime();
    const now = new Date(2026, 2, 14, 20, 0).getTime();
    expect(handoffMessage({ deviceName: 'your phone', at, fraction: 0.4, paragraph: 13 }, now))
      .toBe('Continue from paragraph 14 · you were reading this on your phone at 08:12');
  });
  it('falls back to the percentage, and names an earlier day', () => {
    const at = new Date(2026, 2, 13, 8, 12).getTime();
    const now = new Date(2026, 2, 14, 20, 0).getTime();
    expect(handoffMessage({ deviceName: 'your tablet', at, fraction: 0.42, paragraph: null }, now))
      .toBe('Continue from 42 % · you were reading this on your tablet yesterday at 08:12');
  });
});

describe('articleBlocks', () => {
  it('counts paragraphs and headings with text, in order', () => {
    const root = document.createElement('article');
    root.innerHTML = '<div class="prose"><h2>A</h2><p>one</p><p> </p><ul><li>two</li></ul></div><p>outside</p>';
    expect(articleBlocks(root).map((e) => e.textContent)).toEqual(['A', 'one', 'two']);
  });
});

describe('push and pull', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    putEntryProgress.mockClear();
    getEntryProgress.mockReset();
    offline = false;
    resetHandoff();
  });
  afterEach(() => vi.useRealTimers());

  it('sends a save after 4 s, once per story however many saves came', () => {
    const entry = { id: '5', title: 'S' };
    saveStoryProgress(entry, 0.2, 1, 3);
    saveStoryProgress(entry, 0.3, 2, 6);
    expect(putEntryProgress).not.toHaveBeenCalled();
    vi.advanceTimersByTime(4000);
    expect(putEntryProgress).toHaveBeenCalledTimes(1);
    const [id, body] = putEntryProgress.mock.calls[0] as unknown as [number, Record<string, unknown>];
    expect(id).toBe('5');
    expect(body).toMatchObject({ fraction: 0.3, paragraph: 6, device_name: expect.stringMatching(/^your /) });
  });

  it('sends the rest with keepalive when the page hides', () => {
    saveStoryProgress({ id: '6', title: 'S' }, 0.5, 1, 2);
    flushPushes();
    expect(putEntryProgress).toHaveBeenCalledTimes(1);
    expect((putEntryProgress.mock.calls[0] as unknown[])[2]).toEqual({ keepalive: true });
  });

  it('does not send while offline', () => {
    offline = true;
    saveStoryProgress({ id: '7', title: 'S' }, 0.5, 1);
    vi.advanceTimersByTime(5000);
    expect(putEntryProgress).not.toHaveBeenCalled();
  });

  it('pulls other devices into remote, from the last cursor, and skips its own', async () => {
    const mine = localStorage.getItem('lighthouse-device-id') ?? '';
    getEntryProgress.mockResolvedValueOnce([
      { entry_id: '9', fraction: 0.6, paragraph: 20, device_id: 'other', device_name: 'your phone', updated_at: 5000 },
      { entry_id: '10', fraction: 0.6, paragraph: 2, device_id: mine || 'none', device_name: 'x', updated_at: 4000 },
    ]);
    await pullHandoff(100_000);
    expect(getEntryProgress).toHaveBeenCalledWith(0, 50);
    expect(getStoryProgress('9')?.remote).toEqual({ deviceName: 'your phone', at: 5000, fraction: 0.6, paragraph: 20 });
    getEntryProgress.mockResolvedValueOnce([]);
    await pullHandoff(200_000);
    expect(getEntryProgress).toHaveBeenLastCalledWith(5000, 50);
  });

  it('throttles pulls that come together', async () => {
    getEntryProgress.mockResolvedValue([]);
    await pullHandoff(100_000);
    await pullHandoff(101_000);
    expect(getEntryProgress).toHaveBeenCalledTimes(1);
  });
});
