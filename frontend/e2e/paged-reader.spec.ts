/**
 * The full view of an article on desktop: Cards with Full screen open a story in the paged full view, and
 * F lifts a pane story into the same view (Esc goes back to the pane, a second Esc closes). The full view has the one story bar
 * (Close, Prev/Next, Listen, Read later, Share, Aa, More), Aa opens the reading settings card with Columns, ArrowRight turns the page
 * under the footer's "Page N of M" ("Pages N–M of T" in two columns), and Close sits in More. The footer has a tick per h2 (hover names it,
 * a click jumps) and a turn past the last page shows the next-story card; one more opens that story. One screenshot in light and one in e-ink.
 */
import { expect, test, type Page } from '@playwright/test';
import { entries } from './fixtures/data';
import { freezeTime, mockApi, openList, seedAuth } from './fixtures/mock-api';
import { KEYS } from '../src/lib/storage-keys';
import { DESKTOP } from './viewports';
import { must } from './fixtures/must';

test.use(DESKTOP);
test.setTimeout(90_000);

const STORY = 'City council approves waterfront plan';
const SECTIONS = ['The old cannery', 'Tolls and ferries', 'The vote', 'What happens next'];
const LONG = Array.from({ length: 60 }, (_, i) => `${i % 15 === 0 ? `<h2>${SECTIONS[i / 15]}</h2>` : ''}<p>Paragraph ${i + 1}. The waterfront plan gives the harbour a promenade, after twenty years of talk, and the council voted it through after a long debate over tolls, ferries and the old cannery.</p>`).join('');

// 'full' is Cards with Open stories: Full screen.
type Layout = 'list' | 'full';

/** Loads All feeds; picks Cards and Full screen when asked (the View menu), then opens the story. A pane story is not yet in its full view. */
async function openStory(page: Page, { layout = 'list', einkMode = false }: { layout?: Layout; einkMode?: boolean } = {}) {
  await mockApi(page);
  await seedAuth(page);
  await page.addInitScript(
    ([key, blob]) => {
      if (!localStorage.getItem(key)) localStorage.setItem(key, blob);
    },
    [KEYS.settings, JSON.stringify({ state: { theme: 'light', einkMode, defaultViewMode: 'list', readerToolbarHideDelay: 0 }, version: 19 })],
  );
  await freezeTime(page);
  await page.route('**/v1/entries?*', (route) => {
    const url = new URL(route.request().url());
    const status = url.searchParams.get('status');
    const rows = entries.map((e) => (e.id === '1000' ? { ...e, content: LONG } : e)).filter((e) => !status || e.status === status);
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ total: rows.length, entries: rows }) });
  });
  await page.goto('/');
  await openList(page);
  await expect(page.getByText(STORY).first()).toBeVisible();
  if (layout === 'full') {
    const view = page.getByTestId('docked-bar').getByTestId('view-menu');
    await view.click();
    await page.getByRole('menu', { name: 'View' }).getByRole('menuitemradio', { name: 'Cards', exact: true }).click();
    await view.click();
    await page.getByRole('menu', { name: 'View' }).getByRole('menuitemradio', { name: 'Full screen' }).click();
    await expect(page.getByText(STORY).first()).toBeVisible();
  }
  await page.getByText(STORY).first().click();
}

/** Waits for the full view: the story bar and the paged foot line. */
async function expectFullView(page: Page) {
  await expect(page.getByTestId('reader-page')).toContainText(/Pages? 1(–2)? of \d+/);
}

async function settle(page: Page) {
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
  await page.addStyleTag({ content: '*, *::before, *::after { -webkit-backdrop-filter: none !important; backdrop-filter: none !important; }' });
  await page.waitForTimeout(600);
}

test('Cards with Full screen open the full view: the capsule, Aa with Columns, ArrowRight and Close in More', async ({ page }) => {
  await openStory(page, { layout: 'full' });
  await expectFullView(page);
  const capsule = page.getByTestId('story-bar');
  await expect(capsule.getByTestId('story-crumb')).toContainText('The Daily Ledger');
  for (const name of ['Close', 'Listen', 'Read later', 'Share', 'Reading settings', 'More']) {
    await expect(capsule.getByRole('button', { name, exact: true })).toBeVisible();
  }
  await expect(capsule.getByTestId('bar-read-later')).toBeVisible();
  await expect(capsule.getByTestId('bar-star')).toHaveCount(0);
  // The dark switch is in Reading settings and the details are in More, so the capsule has neither.
  for (const name of ['Close reader', 'Story details', 'Dark mode']) await expect(capsule.getByRole('button', { name })).toHaveCount(0);
  await expect(page.locator('.glass-panel-nav')).toHaveCount(0);

  await capsule.getByRole('button', { name: 'Reading settings' }).click();
  const card = page.getByTestId('side-panel');
  await expect(card.getByTestId('reading-panel')).toBeVisible();
  await expect(card.getByText('Typeface').first()).toBeVisible();
  await expect(card.getByRole('group', { name: 'Theme' })).toBeVisible();
  await expect(card.getByTestId('columns-auto')).toBeVisible();
  await expect(card.getByTestId('columns-1')).toBeVisible();
  await expect(card.getByTestId('columns-2')).toBeVisible();
  await expect(page.getByTestId('story-panel')).toHaveCount(0);
  await capsule.getByRole('button', { name: 'Reading settings' }).click();
  await expect(page.getByTestId('reading-panel')).toHaveCount(0);

  await expect(page.getByTestId('reader-page')).toHaveText(/^Pages? 1(–2)? of \d+$/);
  await expect(page.getByTestId('reader-left')).toHaveText(/\d+ min left/);
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('reader-page')).toHaveText(/^(Page 2|Pages 3–4) of \d+$/);

  // Story details are in More, with Close last; a story that opened here has no pane to go back to.
  await capsule.getByRole('button', { name: 'More' }).click();
  await expect(page.getByRole('menuitem', { name: /Mark as (un)?read/ })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Open original' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Full view' })).toHaveCount(0);
  await page.getByRole('menuitem', { name: 'Story details' }).click();
  await expect(page.getByTestId('story-panel')).toBeVisible();
  await capsule.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Close' }).click();
  await expect(page.getByTestId('full-view')).toHaveCount(0);
});

test('F lifts a pane story into the full view; Prev and Next keep it; Esc goes back to the pane, a second Esc closes', async ({ page }) => {
  await openStory(page);
  await expect(page.getByTestId('docked-bar')).toHaveAttribute('data-story', 'true');
  await expect(page.getByTestId('full-view')).toHaveCount(0);

  await page.keyboard.press('f');
  await expectFullView(page);
  const capsule = page.getByTestId('story-bar');
  await expect(page.getByTestId('full-view')).toBeVisible();

  // Aa opens the card with Columns here too.
  await capsule.getByRole('button', { name: 'Reading settings' }).click();
  await expect(page.getByTestId('side-panel').getByTestId('columns-auto')).toBeVisible();
  await page.keyboard.press('Escape'); // the card takes this Esc
  await expect(page.getByTestId('reading-panel')).toHaveCount(0);
  await expect(capsule).toBeVisible();

  // Next keeps the lift; Previous comes back.
  await capsule.getByTestId('bar-next').click();
  await expect(capsule).toBeVisible();
  await expect(capsule.getByTestId('bar-prev')).toBeEnabled();
  await capsule.getByTestId('bar-prev').click();
  await expect(capsule).toBeVisible();

  await capsule.getByRole('button', { name: 'More' }).click();
  await expect(page.getByRole('menuitem', { name: 'Back to the pane' })).toBeVisible();
  await page.keyboard.press('Escape'); // the menu takes this Esc
  await expect(page.getByRole('menuitem', { name: 'Back to the pane' })).toHaveCount(0);

  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('reader-page')).toHaveText(/^(Page 2|Pages 3–4) of \d+$/);

  await page.keyboard.press('Escape');
  await expect(page.getByTestId('full-view')).toHaveCount(0);
  await expect(page.getByTestId('docked-bar')).toHaveAttribute('data-story', 'true');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('docked-bar')).toHaveAttribute('data-story', 'false');
});

test('More › Full view lifts the story and the capsule X goes back to the pane', async ({ page }) => {
  await openStory(page);
  await page.getByTestId('docked-bar').getByTestId('bar-more').click();
  await page.getByRole('menuitem', { name: 'Full view' }).click();
  await expectFullView(page);
  await page.getByTestId('story-bar').getByTestId('bar-exit').click();
  await expect(page.getByTestId('full-view')).toHaveCount(0);
  await expect(page.getByTestId('docked-bar')).toHaveAttribute('data-story', 'true');
});

test('the footer has a tick per h2: hover names it, a click jumps', async ({ page }) => {
  await openStory(page, { layout: 'full' });
  await expectFullView(page);
  const ticks = page.getByTestId('section-tick');
  await expect(ticks).toHaveCount(SECTIONS.length);
  // Ticks sit where the fill would be on that page: left to right in reading order.
  const lefts = await ticks.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().left));
  expect([...lefts].sort((a, b) => a - b)).toEqual(lefts);

  await ticks.nth(2).hover();
  await expect(page.getByTestId('section-tip')).toHaveText(SECTIONS[2]);
  await ticks.nth(2).click();
  await expect(page.getByTestId('reader-page')).not.toHaveText(/^Pages? 1(–2)? of/);
  await expect(page.getByRole('heading', { name: SECTIONS[2] })).toBeInViewport();
});

test('a turn past the last page shows the next-story card; Prev hides it; one more turn opens the story', async ({ page }) => {
  await openStory(page, { layout: 'full' });
  await expectFullView(page);
  await expect(page.getByTestId('next-card')).toHaveCount(0);
  await page.getByTestId('section-tick').last().click();
  for (let i = 0; i < 40 && (await page.getByTestId('next-card').count()) === 0; i += 1) {
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(350);
  }
  const card = page.getByTestId('next-card');
  await expect(card).toBeVisible();
  await expect(card).toContainText(/Last page · next in/);
  await expect(card).toContainText('turn the page to start');

  await page.keyboard.press('ArrowLeft');
  await expect(card).toHaveCount(0);
  await page.keyboard.press('ArrowRight');
  await expect(card).toBeVisible();

  await page.waitForTimeout(500);
  await page.keyboard.press('ArrowRight');
  await expect(card).toHaveCount(0);
  await expect(page.getByTestId('story-bar')).toBeVisible();
  await expect(page.getByTestId('reader-page')).toContainText(/Pages? 1(–2)? of \d+/);
});

test('the full view paginated, light', { tag: '@visual' }, async ({ page }) => {
  await openStory(page, { layout: 'full' });
  await expectFullView(page);
  await settle(page);
  await expect(page).toHaveScreenshot('paged-reader-light.png', { maxDiffPixels: 2500 });
});

test('the full view paginated, e-ink', { tag: '@visual' }, async ({ page }) => {
  await openStory(page, { einkMode: true });
  await expectFullView(page);
  await settle(page);
  await expect(page).toHaveScreenshot('paged-reader-eink.png', { maxDiffPixels: 2500 });
});

test('a story beside the list has the foot line: percent read, the track and the minutes left', async ({ page }) => {
  await openStory(page);
  await expect(page.getByTestId('docked-bar')).toHaveAttribute('data-story', 'true');
  await expect(page.getByTestId('reader-percent')).toHaveText(/^\d+ % read$/);
  await expect(page.getByTestId('reader-foot')).toContainText(/\d+ min left/);
  await expect(page.getByTestId('reader-page')).toHaveCount(0);
});

test('the edge arrows are faint until the pointer nears their side', async ({ page }) => {
  await openStory(page, { layout: 'full' });
  await expectFullView(page);
  const next = page.getByRole('button', { name: 'Next page' });
  await page.mouse.move(640, 450);
  await expect(next).toHaveCSS('opacity', '0.22');
  const box = must(await next.boundingBox());
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await expect(next).toHaveCSS('opacity', '1');
  expect(Math.round(box.width)).toBe(38);
});
