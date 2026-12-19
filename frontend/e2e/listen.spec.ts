/**
 * The player band: Listen on a story puts it first in Up next and the band appears with its title; play and pause toggle; Up next lists the story.
 * There is no voice server in the harness, so `window.__E2E_TTS__` makes the store render silent passages instead (a number is how many seconds each lasts).
 */
import { expect, test, type Page } from '@playwright/test';
import { entries } from './fixtures/data';
import { openList, setupApp } from './fixtures/mock-api';
import { DESKTOP, PHONE } from './viewports';
import { must } from './fixtures/must';

test.setTimeout(90_000);

const FIRST = must(entries.find((e) => e.id === '1000'), 'entry 1000');
const sentence = (n: number) => `Sentence number ${n} of this fixture story says something plain and short about the harbour. `;
const body = (title: string) => `<p>${title}. ${Array.from({ length: 8 }, (_, i) => sentence(i + 1)).join('')}</p>`;

/** The mock API, with long stories, and a queue the server keeps. */
async function open(page: Page) {
  await setupApp(page, { theme: 'light' });
  await page.addInitScript(() => { (window as unknown as { __E2E_TTS__: number }).__E2E_TTS__ = 4; });
  await page.route('**/v1/entries?*', (route) => {
    const status = new URL(route.request().url()).searchParams.get('status');
    const rows = entries.map((e) => ({ ...e, content: body(e.title) })).filter((e) => !status || e.status === status);
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ total: rows.length, entries: rows }) });
  });
  const queue: Array<Record<string, unknown>> = [];
  await page.route('**/v1/queue**', async (route) => {
    const request = route.request();
    if (request.method() === 'POST') {
      const b = request.postDataJSON() as Record<string, unknown>;
      const item = { id: String(queue.length + 1), queue: b.queue, kind: b.kind, entry_id: b.entry_id ?? null, ref: '', title: b.title ?? '', position: 1, added_at: 0, entry: { ...FIRST, content: body(FIRST.title) } };
      queue.unshift(item);
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(item) });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: queue }) });
  });
}

test.use(DESKTOP);

test('Listen on a story shows the band; play and pause toggle; Up next lists the story', async ({ page }) => {
  await open(page);
  await page.goto('/');
  await openList(page);
  await page.getByText(FIRST.title).first().click();
  await expect(page.locator('.lh-story-title')).toHaveText(FIRST.title);
  await page.getByTestId('bar-listen').click();
  await page.keyboard.press('Escape');

  const band = page.getByTestId('band');
  await expect(band).toBeVisible();
  await expect(band).toContainText(FIRST.title);
  await expect(band).toHaveAttribute('data-kind', 'story');

  const play = band.getByTestId('player-play');
  await expect(play).toHaveAttribute('aria-label', 'Pause', { timeout: 20_000 });
  await play.click();
  await expect(play).toHaveAttribute('aria-label', 'Play');
  await play.click();
  await expect(play).toHaveAttribute('aria-label', 'Pause');

  await page.getByTestId('rail').getByRole('button', { name: 'Listen', exact: true }).click();
  await expect(page.getByText(FIRST.title).first()).toBeVisible();
});

test('Up next opens with the on-air band: the next episode, the summary line and the radio desk', async ({ page }) => {
  await setupApp(page, { theme: 'light' });
  const entry = { ...FIRST, feed: { id: '1', title: 'Slow Radio' }, duration: 3600, progress: null, enclosures: [] };
  const item = { id: '1', queue: 'up_next', kind: 'episode', entry_id: FIRST.id, ref: '', title: '', position: 1, added_at: 0, entry };
  await page.route('**/v1/queue?*', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [item] }) }));
  await page.route('**/v1/media/summary', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ listen: { new: 3, up_next: 1 }, watch: { new: 0, later: 0 } }) }));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.getByTestId('rail').getByRole('button', { name: 'Listen', exact: true }).click();
  const band = page.getByTestId('onair-band');
  await expect(band).toContainText(FIRST.title);
  await expect(band).toContainText('Next up');
  await expect(band.getByRole('button', { name: '3 new' })).toBeVisible();
  await expect(band.getByTestId('onair-play')).toBeVisible();
  await expect(page.getByTestId('radio-desk')).toBeVisible();
});

test('an OPML file added from Listen comes in as shows, with where their episodes go', async ({ page }) => {
  await setupApp(page, { theme: 'light' });
  let asked = '';
  await page.route('**/v1/import**', (route) => {
    asked = route.request().url();
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ message: 'Imported 2 shows' }) });
  });
  await page.goto('/');
  await page.getByTestId('rail').getByRole('button', { name: 'Listen', exact: true }).click();
  await page.getByRole('button', { name: 'Add a show' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Add', exact: true });
  // Listen's own card first and picked, the OPML file next to it.
  const ways = dialog.getByRole('group', { name: 'Add by' });
  await expect(ways.getByRole('button').locator('b').first()).toHaveText('A podcast');
  await expect(ways.getByRole('button', { name: /A podcast/ })).toHaveAttribute('aria-pressed', 'true');
  await ways.getByRole('button', { name: /Your OPML file.*podcast app/ }).click();
  await expect(dialog).toContainText('Every feed in the file becomes a show in Listen.');
  await dialog.getByRole('group', { name: 'New episodes go to' }).getByRole('button', { name: 'Up next' }).click();
  await dialog.getByTestId('opml-file').setInputFiles({
    name: 'shows.opml',
    mimeType: 'text/xml',
    buffer: Buffer.from('<opml version="2.0"><body><outline text="A" xmlUrl="https://a.example/feed"/></body></opml>'),
  });
  await dialog.getByTestId('subscribe-submit').click();
  await expect(dialog.getByRole('status')).toContainText('Imported 2 shows');
  const query = new URL(asked).searchParams;
  expect(query.get('kind')).toBe('show');
  expect(query.get('arrival')).toBe('up_next');
});

test.describe('on a phone', () => {
  test.use(PHONE);

  test('Add is a bottom sheet nothing in which is wider than the screen', async ({ page }) => {
    await setupApp(page, { theme: 'light' });
    await page.goto('/');
    await page.getByTestId('phone-tabs').getByRole('button', { name: 'Listen', exact: true }).click();
    await page.getByRole('button', { name: 'Add a show' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Add', exact: true });
    await expect(dialog).toBeVisible();
    const widths = await dialog.evaluate((el) => {
      const view = window.innerWidth;
      const all = [el, ...Array.from(el.querySelectorAll<HTMLElement>('.lh-sub-body, .lh-sub-body > *, .lh-field'))];
      return { view, box: el.getBoundingClientRect().width, wide: all.filter((n) => n.scrollWidth > n.clientWidth && getComputedStyle(n).overflowX === 'visible').length };
    });
    expect(widths.box).toBeLessThanOrEqual(widths.view);
    expect(widths.wide).toBe(0);
    // The card strip scrolls inside the sheet instead of widening it.
    const strip = dialog.getByRole('group', { name: 'Add by' });
    expect(await strip.evaluate((el) => el.scrollWidth > el.clientWidth && el.getBoundingClientRect().right <= window.innerWidth)).toBe(true);
  });
});
