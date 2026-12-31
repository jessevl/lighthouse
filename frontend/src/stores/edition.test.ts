/**
 * @file edition.test.ts
 * @description The edition store against a fake /v1/today: the first open takes the server's edition and keeps it for a reload, a re-check sends the ETag, a new edition is offered under the reader, offline keeps what there is, the layout (pages, plans, the anchor, statuses read), opening a story, Add them, a new edition now, earlier issues, the hand (lead, hold with Undo, fewer like this), the optional editions and Today's lines.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EditionSection, ServerEdition, TodayMeta } from '@/lib/edition/types';

const getEntries = vi.fn();
const getEntry = vi.fn();
const updateEntries = vi.fn().mockResolvedValue(undefined);
const getToday = vi.fn();
const addToToday = vi.fn();
const bindTodayNow = vi.fn();
const editToday = vi.fn();
const setFeedWeight = vi.fn();
const resetFeedWeights = vi.fn();
const setTodayOptions = vi.fn();
const getTodayIssue = vi.fn();
vi.mock('@/api/client', () => ({
  api: {
    getEntries: (...args: unknown[]) => getEntries(...args),
    getEntry: (...args: unknown[]) => getEntry(...args),
    updateEntries: (...args: unknown[]) => updateEntries(...args),
    getCategoryEntries: vi.fn(),
    getFeedEntries: vi.fn(),
    setBookmark: vi.fn().mockResolvedValue(undefined),
    getToday: (...args: unknown[]) => getToday(...args),
    addToToday: (...args: unknown[]) => addToToday(...args),
    bindTodayNow: (...args: unknown[]) => bindTodayNow(...args),
    editToday: (...args: unknown[]) => editToday(...args),
    setFeedWeight: (...args: unknown[]) => setFeedWeight(...args),
    resetFeedWeights: (...args: unknown[]) => resetFeedWeights(...args),
    setTodayOptions: (...args: unknown[]) => setTodayOptions(...args),
    getTodayIssue: (...args: unknown[]) => getTodayIssue(...args),
  },
}));
const loadCopy = vi.fn();
vi.mock('@/lib/offline/read-later-copies', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/offline/read-later-copies')>()),
  loadCopy: (...args: unknown[]) => loadCopy(...args),
}));

import { anchorOf, pageCountOf, summaryText, useEditionStore } from './edition';
import { useEntriesStore } from './entries';
import { useConnectivityStore } from './connectivity';
import { useToastsStore } from './toasts';
import { useAiStore } from './ai';
import type { AiStatus } from '@/types/api';
import { gridOf } from '@/lib/edition/grid';
import { firstStoryOn, storyOrder } from '@/lib/edition/binder';
import { loadBinding, loadToday } from '@/lib/edition/persist';
import { bindFixture, cardOf, makeFixture, NOW } from '@/lib/edition/test-fixtures';
import type { Entry } from '@/types/api';

const fixture = makeFixture({ count: 60 });

function serve(list: Entry[]) {
  getEntries.mockImplementation(async (params: { entry_ids?: string[] }) => {
    const rows = params.entry_ids ? list.filter((e) => defined(params.entry_ids).includes(e.id)) : list;
    return { total: rows.length, entries: rows };
  });
}

/** The fake server: the current edition, what it says beside it, and a version for the ETag. */
const server = {
  edition: null as unknown as ServerEdition,
  meta: null as unknown as TodayMeta,
  version: 0,
};

function editionOf(entries: Entry[], boundAt: number, over: Partial<ServerEdition> = {}): ServerEdition {
  const b = bindFixture({ entries, folders: fixture.folders }, new Date(boundAt));
  return { id: String(boundAt), boundAt, date: b.date, period: b.date, kind: 'morning', manual: false, seed: b.seed, held: [], sections: b.sections, cards: b.cards, ai: null, ...over };
}

const etagNow = () => `"${server.edition.boundAt}-${server.version}-${server.meta.newCount}"`;
const answer = () => ({ answer: { ...server.meta, edition: structuredClone(server.edition) }, etag: etagNow() });
/** The server changes its edition (a new version). */
function change(fn: (e: ServerEdition) => void) {
  fn(server.edition);
  server.version++;
}

const freshStory = (id: string, minutesAfter: number): Entry => ({
  ...fixture.entries[0],
  id,
  title: `Fresh story ${id}`,
  published_at: new Date(NOW.getTime() + minutesAfter * 60_000).toISOString(),
});

describe('the edition store', () => {
  beforeEach(() => {
    localStorage.clear();
    for (const fn of [getEntries, getEntry, loadCopy, getToday, addToToday, bindTodayNow, editToday, setFeedWeight, resetFeedWeights, setTodayOptions, getTodayIssue]) fn.mockReset();
    updateEntries.mockClear();
    useToastsStore.setState({ toasts: [] });
    useConnectivityStore.setState({ isOnline: true });
    useEditionStore.getState().reset();
    useEntriesStore.setState({ entries: [], selectedEntry: null });
    serve(fixture.entries);
    server.edition = editionOf(fixture.entries, NOW.getTime());
    server.meta = { newCount: 0, nextBindAt: NOW.getTime() + 22 * 3_600_000, evening: false, weekend: false, finishedFeeds: [], weightedFeeds: 0, heldForTomorrow: [] };
    server.version = 1;
    getToday.mockImplementation(async (_tz: string, etag: string | null) => (etag === etagNow() ? null : answer()));
  });

  const state = () => useEditionStore.getState();

  it('takes the server’s edition on the first open, with the device’s time zone, and keeps it for a reload', async () => {
    await state().ensureBound();
    expect(state().status).toBe('ready');
    expect(getToday).toHaveBeenCalledWith(Intl.DateTimeFormat().resolvedOptions().timeZone, null);
    expect(state().binding?.sections.map((s) => s.id)).toEqual(server.edition.sections.map((s) => s.id));
    expect(loadToday()?.etag).toBe(etagNow());
    expect(state().meta?.nextBindAt).toBe(server.meta.nextBindAt);

    // A reload: the device shows its copy at once and re-checks with the ETag: unchanged, a 304.
    useEditionStore.getState().reset();
    getToday.mockClear();
    const ids = defined(loadBinding()).sections.flatMap((s) => s.storyIds);
    await state().ensureBound();
    expect(getToday).toHaveBeenCalledWith(expect.any(String), etagNow());
    expect(defined(state().binding).sections.flatMap((s) => s.storyIds)).toEqual(ids);
  });

  it('offers a new edition under the reader instead of swapping it in', async () => {
    await state().ensureBound();
    await state().layout(gridOf(6, 4));
    const first = defined(state().binding).boundAt;
    server.edition = editionOf(fixture.entries.slice(10), NOW.getTime() + 86_400_000);
    await state().ensureBound({ underReader: true });
    expect(state().dueWhileShown).toBe(true);
    expect(defined(state().binding).boundAt).toBe(first);
    await state().bindNow();
    expect(state().dueWhileShown).toBe(false);
    expect(defined(state().binding).boundAt).toBe(server.edition.boundAt);
    expect(defined(state().binding).date).toBe('2026-10-27');
  });

  it('offline: keeps what there is, and says nothing is bound without it', async () => {
    useConnectivityStore.setState({ isOnline: false });
    await state().ensureBound();
    expect(state().status).toBe('offline-empty');
    expect(getToday).not.toHaveBeenCalled();

    useConnectivityStore.setState({ isOnline: true });
    await state().ensureBound();
    useEditionStore.getState().reset();
    useConnectivityStore.setState({ isOnline: false });
    await state().ensureBound();
    expect(state().status).toBe('ready');
    expect(defined(state().binding).date).toBe('2026-10-26');
  });

  it('a failed request keeps the edition it has', async () => {
    await state().ensureBound();
    const had = state().binding;
    getToday.mockRejectedValueOnce(new Error('down'));
    await state().ensureBound({ underReader: true });
    expect(state().binding).toBe(had);
    expect(state().status).toBe('ready');
  });

  it('lays out pages, caches them and persists the quote story', async () => {
    await state().ensureBound();
    await state().layout(gridOf(6, 4));
    const { pages, binding } = state();
    expect(pages[0].kind).toBe('cover');
    expect(pages[pages.length - 1].kind).toBe('end');
    expect(Object.keys(defined(binding).pageCache)).toContain('6x4');
    expect(defined(loadBinding()).pageCache['6x4']).toBeTruthy();
    expect(state().sections.length).toBe(defined(binding).sections.length);
  });

  it('a reflow keeps the first story of the current page at the start of a page', async () => {
    await state().ensureBound();
    await state().layout(gridOf(7, 6));
    const wide = state().pages;
    const index = wide.findIndex((p, i) => i >= 2 && p.kind === 'page' && p.template !== 'opener');
    state().goTo(index);
    const anchor = anchorOf(defined(state().binding), wide[index]);
    expect(anchor).not.toBeNull();
    await state().layout(gridOf(6, 4));
    const page = state().pages[state().page];
    const starts = state().pages.some((p) => firstStoryOn(p) === anchor);
    expect(starts).toBe(true);
    expect(storyOrder(state().pages)).toContain(anchor);
    expect(page.kind).not.toBe('cover');
  });

  it('an Opener is kept by its section, so a reflow lands on the Opener again', async () => {
    await state().ensureBound();
    await state().layout(gridOf(6, 4));
    const at = state().pages.findIndex((p) => p.template === 'opener');
    expect(at).toBeGreaterThan(0);
    state().goTo(at);
    expect(defined(state().binding).anchor).toMatch(/^opener:/);
    await state().layout(gridOf(7, 6));
    expect(state().pages[state().page].template).toBe('opener');
    expect(state().pages[state().page].sectionId).toBe(defined(state().pages.find((p) => p.template === 'opener')).sectionId);
  });

  it('asks the server which stories are read and keeps them on the pages', async () => {
    await state().ensureBound();
    const target = defined(state().binding).sections[1].storyIds[0];
    useEditionStore.setState({ staleStatus: true });
    serve(fixture.entries.map((e) => (e.id === target ? { ...e, status: 'read' as const } : e)));
    await state().layout(gridOf(6, 4));
    expect(state().readIds.has(target)).toBe(true);
    expect(storyOrder(state().pages)).toContain(target);
    expect(defined(state().sections.find((s) => s.id === defined(state().binding).sections[1].id)).left).toBe(defined(state().binding).sections[1].storyIds.length - 1);
  });

  it('an opened story stays on its page until the next bind', async () => {
    await state().ensureBound();
    await state().layout(gridOf(6, 4));
    const id = defined(state().binding).sections[1].storyIds[1];
    const page = state().pageOf(id);
    await state().open(id);
    await state().layout(gridOf(6, 4));
    expect(state().readIds.has(id)).toBe(true);
    expect(state().pageOf(id)).toBe(page);
  });

  it('on the phone, a story of the first section stays on the page it was opened from: the front page repeats it', async () => {
    await state().ensureBound();
    await state().layout(gridOf(2, 6, { phone: true }));
    const lead = defined(state().binding).sections[0].storyIds[0];
    expect(state().pageOf(lead)).toBe(0);
    state().goTo(1);
    expect(firstStoryOn(state().pages[1])).toBe(lead);
    expect(state().pageOf(lead)).toBe(1);
    // A reload, or a new height, comes back to the section's page and not to the front page.
    await state().layout(gridOf(2, 5, { phone: true }));
    expect(state().page).toBe(1);
  });

  it('an opened story stays on its page while the edition changes elsewhere, and a change is laid out again', async () => {
    await state().ensureBound();
    await state().layout(gridOf(6, 4));
    const id = defined(state().binding).sections[1].storyIds[1];
    await state().open(id);
    // Another device held a story of the first section: the next check lays the pages out again.
    const gone = server.edition.sections[0].storyIds[0];
    change((e) => {
      e.sections[0].storyIds = e.sections[0].storyIds.slice(1);
      delete e.cards[gone];
    });
    await state().refreshNew();
    expect(storyOrder(state().pages)).not.toContain(gone);
    expect(defined(state().binding).opened).toEqual([id]);
    expect(state().readIds.has(id)).toBe(true);
  });

  describe('a new edition on demand', () => {
    beforeEach(async () => {
      await state().ensureBound();
      await state().layout(gridOf(6, 4));
    });

    it('takes the manual edition the server binds and lays it out at once', async () => {
      const manual = editionOf(fixture.entries.slice(5), NOW.getTime() + 3_600_000, { manual: true });
      bindTodayNow.mockImplementation(async () => {
        server.edition = manual;
        return answer();
      });
      await state().bindManual();
      expect(defined(state().binding).manual).toBe(true);
      expect(defined(state().binding).boundAt).toBe(manual.boundAt);
      expect(state().pages.length).toBeGreaterThan(0);
      expect(state().page).toBe(0);
      expect(defined(loadBinding()).boundAt).toBe(manual.boundAt);
    });

    it('keeps the current edition and says so when nothing is unread', async () => {
      const daily = state().binding;
      bindTodayNow.mockRejectedValue(Object.assign(new Error('API Error 409'), { status: 409 }));
      await state().bindManual();
      expect(state().binding).toBe(daily);
      expect(useToastsStore.getState().toasts[0].message).toBe('Nothing new to bind');
    });

    it('does nothing offline', async () => {
      useConnectivityStore.setState({ isOnline: false });
      await state().bindManual();
      expect(bindTodayNow).not.toHaveBeenCalled();
    });
  });

  describe('earlier issues', () => {
    beforeEach(async () => {
      await state().ensureBound();
      await state().layout(gridOf(6, 4));
    });

    it('opens an issue from the server, pauses the checks and goes back to where the reader was', async () => {
      state().goTo(2);
      const past = editionOf(fixture.entries.slice(20), NOW.getTime() - 86_400_000);
      getTodayIssue.mockResolvedValue(past);
      await state().openIssue(past.id);
      expect(getTodayIssue).toHaveBeenCalledWith(past.id);
      expect(state().issue).toBe(past.id);
      expect(defined(state().binding).boundAt).toBe(past.boundAt);
      // Nothing of a past issue is saved over Today, and the checks wait.
      expect(defined(loadBinding()).boundAt).toBe(NOW.getTime());
      getToday.mockClear();
      await state().refreshNew();
      expect(getToday).not.toHaveBeenCalled();
      await state().backToToday();
      expect(state().issue).toBeNull();
      expect(defined(state().binding).boundAt).toBe(NOW.getTime());
      expect(state().page).toBe(2);
    });

    it('says an earlier issue needs a connection', async () => {
      useConnectivityStore.setState({ isOnline: false });
      getTodayIssue.mockRejectedValue(new Error('offline'));
      await state().openIssue('1');
      expect(state().issue).toBeNull();
      expect(useToastsStore.getState().toasts[0].message).toBe('Earlier issues need a connection');
    });
  });

  describe('open', () => {
    beforeEach(async () => {
      await state().ensureBound();
      await state().layout(gridOf(6, 4));
    });
    const someId = () => defined(state().binding).sections[1].storyIds[1];

    it('uses the entries of the bind, marks the story read and records it as opened', async () => {
      const id = someId();
      const entry = await state().open(id);
      expect(entry.id).toBe(id);
      expect(getEntry).not.toHaveBeenCalled();
      expect(state().readIds.has(id)).toBe(true);
      expect(defined(state().binding).opened).toEqual([id]);
      expect(defined(loadBinding()).opened).toEqual([id]);
    });

    it('asks the server, then the Read later copy, then falls back to the card', async () => {
      const id = someId();
      state().entries.delete(id);
      getEntry.mockResolvedValueOnce({ ...fixture.entries[0], id, title: 'From the server' });
      expect((await state().open(id)).title).toBe('From the server');

      const second = defined(state().binding).sections[1].storyIds[2];
      state().entries.delete(second);
      getEntry.mockRejectedValueOnce(new Error('offline'));
      loadCopy.mockResolvedValueOnce({ ...fixture.entries[0], id: second, title: 'From the copy' });
      expect((await state().open(second)).title).toBe('From the copy');

      const third = defined(state().binding).sections[1].storyIds[3];
      state().entries.delete(third);
      getEntry.mockRejectedValueOnce(new Error('offline'));
      loadCopy.mockResolvedValueOnce(null);
      const entry = await state().open(third);
      expect(entry.id).toBe(third);
      expect(entry.title).toBe(defined(state().binding).cards[third].title);
    });
  });

  it('turning and jumping never touch the server', async () => {
    await state().ensureBound();
    await state().layout(gridOf(6, 4));
    state().turnBy(1);
    expect(state().page).toBe(1);
    state().turnBy(-1);
    state().turnBy(-1);
    expect(state().page).toBe(0);
    const section = defined(state().sections.find((s) => s.pages > 0));
    state().jumpSection(section.id);
    expect(state().page).toBe(section.firstPage);
    state().end();
    expect(state().pages[state().page].kind).toBe('end');
    state().home();
    expect(state().page).toBe(0);
    expect(updateEntries).not.toHaveBeenCalled();
  });

  it('marks the other stories read in one call and leaves the opened ones alone', async () => {
    await state().ensureBound();
    await state().layout(gridOf(6, 4));
    const total = Object.keys(defined(state().binding).cards).length;
    const opened = defined(state().binding).sections[0].storyIds[0];
    await state().open(opened);
    const marked = await state().markRest();
    expect(marked).toHaveLength(total - 1);
    expect(marked).not.toContain(opened);
    expect(updateEntries).toHaveBeenCalledTimes(1);
    expect(updateEntries.mock.calls[0][0]).toMatchObject({ status: 'read' });
    expect(updateEntries.mock.calls[0][0].entry_ids).toHaveLength(total - 1);
    expect(useToastsStore.getState().toasts[0].actionLabel).toBe('Undo');
  });

  it('order follows the pages', async () => {
    await state().ensureBound();
    await state().layout(gridOf(6, 4));
    expect(state().order()).toEqual(storyOrder(state().pages));
    expect(state().pageOf(state().order()[0])).toBeGreaterThanOrEqual(0);
  });

  it('counts the new stories the server reports, and Add them lands on the new section', async () => {
    await state().ensureBound();
    await state().layout(gridOf(6, 4));
    const fresh = [freshStory('9001', 5), freshStory('9002', 6), freshStory('9003', 7)];
    serve([...fresh, ...fixture.entries]);
    server.meta.newCount = 3;
    await state().refreshNew();
    expect(state().newCount).toBe(3);
    addToToday.mockImplementation(async () => {
      server.meta.newCount = 0;
      change((e) => {
        e.sections.push({ id: 'new', kind: 'new', title: 'Since this morning', folderId: null, storyIds: ['9003', '9002', '9001'] } as EditionSection);
        for (const f of fresh) e.cards[f.id] = cardOf(f);
        e.addedAt = NOW.getTime() + 600_000;
      });
      return answer();
    });
    await state().addNew();
    const sections = defined(state().binding).sections;
    expect(sections[sections.length - 1].storyIds).toEqual(['9003', '9002', '9001']);
    expect(state().newCount).toBe(0);
    expect(defined(state().binding).boundAt).toBe(NOW.getTime());
    expect(state().pages[state().page].sectionId).toBe('new');
  });

  it('leads with a story, holds one with an Undo, and asks for fewer from a feed, all on the server', async () => {
    await state().ensureBound();
    await state().layout(gridOf(6, 4));
    const pick = defined(state().binding).sections[1].storyIds[0];
    editToday.mockImplementation(async (action: string, id: string) => {
      change((e) => {
        const from = e.sections.find((s) => s.storyIds.includes(id));
        if (action === 'lead' && from) {
          from.storyIds = from.storyIds.filter((x) => x !== id);
          e.sections[0].storyIds.unshift(id);
          e.lead = id;
        }
        if (action === 'hold' && from) {
          from.storyIds = from.storyIds.filter((x) => x !== id);
          server.meta.heldForTomorrow = [{ id, feedId: e.cards[id].feedId }];
          delete e.cards[id];
        }
        if (action === 'unhold') {
          e.sections[0].storyIds.unshift(id);
          e.cards[id] = cardOf(defined(fixture.entries.find((x) => x.id === id)));
          server.meta.heldForTomorrow = [];
        }
      });
      return answer();
    });
    await state().leadWith(pick);
    expect(editToday).toHaveBeenLastCalledWith('lead', pick);
    expect(defined(state().binding).lead).toBe(pick);
    expect(state().page).toBe(0);

    await state().holdForTomorrow(pick);
    expect(storyOrder(state().pages)).not.toContain(pick);
    expect(state().meta?.heldForTomorrow.map((h) => h.id)).toEqual([pick]);
    const undo = useToastsStore.getState().toasts.find((t) => t.message === 'Held for tomorrow');
    defined(undo).onAction?.();
    await vi.waitFor(() => expect(storyOrder(state().pages)).toContain(pick));
    expect(editToday).toHaveBeenLastCalledWith('unhold', pick);

    setFeedWeight.mockResolvedValue({ before: 0 });
    await state().fewerLikeThis(pick);
    expect(setFeedWeight).toHaveBeenCalledWith({ feed_id: defined(state().binding).cards[pick].feedId, bump: true });
    defined(useToastsStore.getState().toasts.find((t) => t.message.startsWith('Fewer from'))).onAction?.();
    expect(setFeedWeight).toHaveBeenLastCalledWith({ feed_id: defined(state().binding).cards[pick].feedId, weight: 0 });
  });

  it('says so when an edit fails or the device is offline', async () => {
    await state().ensureBound();
    const pick = defined(state().binding).sections[1].storyIds[0];
    editToday.mockRejectedValue(new Error('down'));
    await state().leadWith(pick);
    expect(useToastsStore.getState().toasts[0].message).toBe('Could not lead with this story');
    useConnectivityStore.setState({ isOnline: false });
    await state().holdForTomorrow(pick);
    expect(useToastsStore.getState().toasts.some((t) => t.message === 'Could not hold the story: you are offline')).toBe(true);
  });

  it('switches the optional editions and resets the weights on the server', async () => {
    await state().ensureBound();
    setTodayOptions.mockImplementation(async (o: { evening: boolean; weekend: boolean }) => {
      Object.assign(server.meta, o);
      server.version++;
      return answer();
    });
    await state().setOptions({ evening: true, weekend: false });
    expect(setTodayOptions).toHaveBeenCalledWith({ evening: true, weekend: false });
    expect(state().meta?.evening).toBe(true);
    useEditionStore.setState({ meta: { ...defined(state().meta), weightedFeeds: 2 } });
    resetFeedWeights.mockResolvedValue(undefined);
    await state().resetWeights();
    expect(state().meta?.weightedFeeds).toBe(0);
  });

  it('takes the editor’s note as the server writes it, checking again while it writes', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      useAiStore.setState({ status: { show: { today: true }, can: { today: true } } as unknown as AiStatus });
      await state().ensureBound();
      expect(state().binding?.ai).toBeUndefined();
      const first = server.edition.sections[0].storyIds[0];
      change((e) => {
        e.ai = { note: [{ text: 'Rain all week.', ids: [first], para: 0 }], model: 'Qwen', done: true };
      });
      await vi.advanceTimersByTimeAsync(45_000);
      await vi.waitFor(() => expect(state().binding?.ai?.done).toBe(true));
      expect(loadBinding()?.ai?.note[0]).toEqual({ text: 'Rain all week.', ids: [first], para: 0 });
      // Done: no more checks for the note.
      getToday.mockClear();
      await vi.advanceTimersByTimeAsync(90_000);
      expect(getToday).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
      useAiStore.setState({ status: null });
    }
  });
});

describe('the pane summary', () => {
  it('reads when the edition was bound and how many pages this device laid out', () => {
    expect(summaryText(null, 0)).toBe('Binds at 06:00');
    const binding = { boundAt: new Date(2026, 9, 26, 6, 0).getTime(), pageCache: {} } as never;
    expect(summaryText(binding, 14)).toBe('Bound at 06:00 · 14 pages');
    expect(summaryText(binding, 1)).toBe('Bound at 06:00 · 1 page');
    expect(summaryText(binding, 0)).toBe('Bound at 06:00');
  });
  it('takes the page count from the last stored plan when no layout is live', () => {
    const binding = { pageCache: { '7x6': { pages: new Array(5) }, '6x4': { pages: new Array(8) } } } as never;
    expect(pageCountOf(binding, 0)).toBe(10);
    expect(pageCountOf(binding, 12)).toBe(12);
    expect(pageCountOf(null, 0)).toBe(0);
  });
});

/** Narrows a value the test has just arranged to exist; a miss fails the test with a clear message instead of a TypeError later. */
function defined<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('expected a value');
  return value;
}
