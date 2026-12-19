/**
 * @file today.ts
 * @description The fixture server's Today (`/v1/today`): it binds the regular unread stories into an edition the first time it is asked (with the app's test binder, the same sections the layout tests use), answers with an ETag and a 304, adds the "new since" stories on Add them, binds a new edition on request, keeps the earlier issues, and answers the hand (lead, hold, unhold), the weights and the optional editions. State lives per page.
 * Used by: mock-api.ts.
 */
import type { Route } from '@playwright/test';
import type { Category, Entry } from '../../src/types/api';
import { bindFixture, cardOf } from '../../src/lib/edition/test-fixtures';
import type { EditionSection, ServerEdition, TodayMeta } from '../../src/lib/edition/types';

export interface TodayMockOptions {
  /** Earlier issues to serve, by date (`YYYY-MM-DD`), newest first: the same stories as today's under older dates. */
  pastIssues?: string[];
}

const json = (route: Route, body: unknown, status = 200, headers: Record<string, string> = {}) =>
  route.fulfill({ status, contentType: 'application/json', headers, body: JSON.stringify(body) });

/** The Today routes of one page. `now` is the fixture clock; `stories` the regular unread stories; `fresh` those published since (Add them). */
export function todayMock(now: Date, stories: () => Entry[], folders: () => Category[], fresh: () => Entry[], opts: TodayMockOptions = {}) {
  let current: ServerEdition | null = null;
  let issues: ServerEdition[] = [];
  let version = 1;
  let added = false;
  const held: { id: string; feedId: string }[] = [];
  const meta: Omit<TodayMeta, 'newCount' | 'heldForTomorrow'> = { nextBindAt: 0, evening: false, weekend: false, finishedFeeds: [], weightedFeeds: 0 };

  const bind = (at: number, manual = false): ServerEdition => {
    const visible = folders().filter((c) => !c.hide_globally);
    const list = stories().filter((e) => e.status === 'unread' && (!e.feed?.kind || e.feed.kind === 'articles') && !e.feed?.hide_globally);
    const b = bindFixture({ entries: list, folders: visible.map((c) => ({ id: c.id, title: c.title, hidden: false })) }, new Date(at));
    return { id: String(at), boundAt: at, date: b.date, period: b.date, kind: 'morning', manual, seed: b.seed, held: [], sections: b.sections, cards: b.cards, ai: null };
  };
  const ensure = (): ServerEdition => {
    if (!current) {
      current = bind(now.getTime());
      issues = (opts.pastIssues ?? []).map((date, i) => ({ ...structuredClone(current as ServerEdition), id: String(Date.parse(`${date}T06:00:00`) + i), boundAt: Date.parse(`${date}T06:00:00`) + i, date, period: date }));
      const next = new Date(now);
      next.setHours(next.getHours() < 6 ? 6 : 30, 0, 0, 0);
      meta.nextBindAt = next.getTime();
    }
    return current;
  };
  const newCount = () => (added ? 0 : fresh().length);
  const etag = () => `"${ensure().boundAt}-${version}-${newCount()}"`;
  const answer = (route: Route) => {
    const tag = etag();
    if (route.request().headers()['if-none-match'] === tag) return route.fulfill({ status: 304, headers: { ETag: tag } });
    return json(route, { ...meta, newCount: newCount(), heldForTomorrow: held, edition: ensure() }, 200, { ETag: tag });
  };
  const body = (route: Route) => (route.request().postDataJSON() ?? {}) as Record<string, unknown>;
  const without = (e: ServerEdition, id: string) => {
    e.sections = e.sections.map((s) => ({ ...s, storyIds: s.storyIds.filter((x) => x !== id) })).filter((s) => s.storyIds.length > 0);
  };

  /** Answers a /v1/today route; false when the path is not one. */
  return async function handle(route: Route, method: string, path: string): Promise<boolean> {
    if (!path.startsWith('/today')) return false;
    const ed = ensure();
    if (method === 'GET' && path === '/today') await answer(route);
    else if (method === 'POST' && path === '/today/add') {
      const list = fresh();
      if (!added && list.length) {
        for (const e of list) ed.cards[e.id] = cardOf(e);
        ed.sections.push({ id: 'new', kind: 'new', title: 'Since this morning', folderId: null, storyIds: [...list].reverse().map((e) => e.id) } as EditionSection);
        ed.addedAt = now.getTime() + 60_000;
      }
      added = true;
      version++;
      await answer(route);
    } else if (method === 'POST' && path === '/today/bind') {
      issues.unshift(ed);
      // An hour on by the fixture clock: the same day, a later time.
      current = bind(ed.boundAt + 3_600_000, true);
      await answer(route);
    } else if (method === 'POST' && /^\/today\/(lead|hold|unhold)$/.test(path)) {
      const id = String(body(route).id);
      const action = path.slice('/today/'.length);
      if (action !== 'unhold' && !ed.cards[id]) return json(route, { error_message: 'Story not in this edition' }, 404).then(() => true);
      if (action === 'lead') {
        without(ed, id);
        const top = ed.sections.find((s) => s.kind === 'top');
        if (top) top.storyIds.unshift(id);
        else ed.sections.unshift({ id: 'top', kind: 'top', title: 'Top stories', folderId: null, storyIds: [id] });
        ed.lead = id;
      } else if (action === 'hold') {
        held.push({ id, feedId: ed.cards[id].feedId });
        without(ed, id);
      } else {
        const at = held.findIndex((h) => h.id === id);
        if (at >= 0) {
          held.splice(at, 1);
          const story = stories().find((e) => e.id === id);
          if (story) {
            ed.cards[id] = cardOf(story);
            ed.sections[0]?.storyIds.unshift(id);
          }
        }
      }
      version++;
      await answer(route);
    } else if (method === 'PUT' && path === '/today/options') {
      const b = body(route);
      meta.evening = b.evening === true;
      meta.weekend = b.weekend === true;
      version++;
      await answer(route);
    } else if (method === 'PUT' && path === '/today/weights') {
      meta.weightedFeeds += body(route).bump ? 1 : 0;
      version++;
      await json(route, { before: 0 });
    } else if (method === 'DELETE' && path === '/today/weights') {
      meta.weightedFeeds = 0;
      version++;
      await route.fulfill({ status: 204 });
    } else if (method === 'GET' && path === '/today/issues') {
      await json(route, { issues: issues.map((i) => ({ id: i.id, boundAt: i.boundAt, date: i.date, kind: i.kind, manual: i.manual, stories: i.sections.reduce((n, s) => n + s.storyIds.length, 0) })) });
    } else if (method === 'GET' && path.startsWith('/today/issues/')) {
      const issue = issues.find((i) => i.id === path.slice('/today/issues/'.length));
      await (issue ? json(route, { edition: issue }) : json(route, { error_message: 'Issue not found' }, 404));
    } else await json(route, { error_message: 'not found' }, 404);
    return true;
  };
}
