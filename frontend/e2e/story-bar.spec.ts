/**
 * The story bar: one bar, an action list in one order, folding by its own width.
 * Desktop only. Behaviour and geometry, no screenshots: every button stays inside the docked bar, the More badge says how many
 * actions are waiting, More lists them first and ends with Story details, Full view and Close, and the list bar has ONE View menu.
 */
import { expect, test, type Page } from '@playwright/test';
import { entries } from './fixtures/data';
import { freezeTime, mockApi, mockHnThread, openList, seedAuth } from './fixtures/mock-api';
import { KEYS } from '../src/lib/storage-keys';
import { must } from './fixtures/must';

test.setTimeout(90_000);

const STORY_ID = '1000';
const STORY = 'City council approves waterfront plan';
const HN_ITEM = 4242;
const HN_THREAD = { id: HN_ITEM, created_at: '2026-03-13T10:00:00.000Z', author: 'submitter', title: STORY, url: 'https://example.com/waterfront', text: null, points: 3, parent_id: null, children: [] };

async function open(page: Page) {
  await mockApi(page);
  await seedAuth(page);
  await page.addInitScript(
    ([key, blob]) => {
      if (!localStorage.getItem(key)) localStorage.setItem(key, blob);
    },
    [KEYS.settings, JSON.stringify({ state: { theme: 'light', defaultViewMode: 'list' }, version: 19 })],
  );
  await freezeTime(page);
  await page.route('**/v1/entries?*', (route) => {
    const status = new URL(route.request().url()).searchParams.get('status');
    const rows = entries.map((e) => (e.id === STORY_ID ? { ...e, comments_url: `https://news.ycombinator.com/item?id=${HN_ITEM}` } : e)).filter((e) => !status || e.status === status);
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ total: rows.length, entries: rows }) });
  });
  await mockHnThread(page, HN_THREAD);
  await page.goto('/');
  await openList(page);
  await expect(page.getByText(STORY).first()).toBeVisible();
  await page.getByText(STORY).first().click();
  await expect(page.locator('.lh-story-title')).toHaveText(/City council approves waterfront plan/);
}

const DROPPABLE = ['bar-listen', 'bar-reader-view', 'bar-discussion', 'bar-read-later', 'bar-share'];

for (const width of [1440, 1180]) {
  test.describe(`at ${width}`, () => {
    // Pin a desktop screen: Playwright's setViewportSize resets window.screen, and a narrow screen on a touch machine reads as a tablet.
    test.use({ viewport: { width, height: 900 }, screen: { width: 1920, height: 1080 } });

    test('every button sits inside the bar, the badge counts what waits in More, and More lists it first', async ({ page }) => {
      await open(page);
      await page.getByTestId('bar-panel').click();
      await expect(page.getByTestId('reading-panel')).toBeVisible();

      const bar = page.getByTestId('docked-bar');
      const box = must(await bar.boundingBox());
      const buttons = bar.getByTestId('story-bar').getByRole('button');
      const total = await buttons.count();
      expect(total).toBeGreaterThan(3);
      for (let i = 0; i < total; i += 1) {
        const b = await buttons.nth(i).boundingBox();
        if (!b) continue;
        expect(b.x).toBeGreaterThanOrEqual(box.x - 0.5);
        expect(b.x + b.width).toBeLessThanOrEqual(box.x + box.width + 0.5);
        expect(b.y).toBeGreaterThanOrEqual(box.y - 0.5);
        expect(b.y + b.height).toBeLessThanOrEqual(box.y + box.height + 0.5);
      }

      // The things that never fold.
      await expect(bar.getByRole('group', { name: 'Previous and next story' })).toBeVisible();
      await expect(page.getByTestId('bar-panel')).toBeVisible();
      await expect(page.getByTestId('bar-more')).toBeVisible();
      // No Moon, no Story details and no panel button.
      await expect(bar.getByRole('button', { name: 'Dark mode' })).toHaveCount(0);
      await expect(bar.getByRole('button', { name: 'Story details' })).toHaveCount(0);

      let onBar = 0;
      for (const id of DROPPABLE) onBar += await bar.getByTestId(id).count();
      const badge = bar.getByTestId('more-badge');
      const waiting = (await badge.count()) ? Number(await badge.textContent()) : 0;
      expect(onBar + waiting).toBe(DROPPABLE.length);
      await expect(bar.getByTestId('bar-star')).toHaveCount(0);

      await page.getByTestId('bar-more').click();
      const rows = page.getByRole('menu', { name: 'More' }).locator('[data-mi-id]');
      const ids = await rows.evaluateAll((els) => els.map((el) => el.getAttribute('data-mi-id')));
      // What folded comes first (in bar order), then the rest in a fixed order.
      const tail = ['toggleRead', 'openOriginal', 'queue', 'details', 'fullView', 'close'];
      expect(ids.slice(waiting).filter((id) => id !== 'refetch')).toEqual(tail);
      expect(ids.length).toBeGreaterThanOrEqual(waiting + tail.length);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('menu', { name: 'More' })).toHaveCount(0);
    });
  });
}

test.describe('Read later on the bar', () => {
  test.use({ viewport: { width: 1440, height: 900 }, screen: { width: 1920, height: 1080 } });

  test('there is no star; S toggles Read later and the pressed state follows', async ({ page }) => {
    await open(page);
    const later = page.getByTestId('bar-read-later');
    await expect(page.getByTestId('bar-star')).toHaveCount(0);
    // The fixture story may already be kept (Read later is the server's starred flag). Wait until the bar shows that,
    // rather than reading the button once: read too early it still says "not kept", and S would seem to do nothing.
    const before = must(entries.find((e) => e.id === STORY_ID), 'the story').starred;
    await expect(later).toHaveAttribute('aria-pressed', String(before));
    await page.keyboard.press('s');
    await expect(later).toHaveAttribute('aria-pressed', String(!before));
    await later.click();
    await expect(later).toHaveAttribute('aria-pressed', String(before));
  });
});

// A narrow bar folds actions into More, and the badge counts them. Under 768 px the window gets the phone shell and its capsule,
// and the narrowest desktop shell (768 px, the story over the list) still leaves the docked bar about 690 px, where all five actions fit
// (lib/story-actions: folding starts under about 590 px). So the bar itself is narrowed here, as a narrow grid cell would: it folds by its own
// width (one ResizeObserver), whatever made it narrow.
test.describe('narrow', () => {
  test.use({ viewport: { width: 800, height: 900 }, screen: { width: 1920, height: 1080 } });

  test('narrow bar folds more into More', async ({ page }) => {
    await open(page);
    const bar = page.getByTestId('docked-bar');
    const badge = bar.getByTestId('more-badge');
    await expect(badge).toHaveCount(0);
    await page.addStyleTag({ content: '[data-testid="docked-bar"] [data-testid="story-bar"] { width: 480px !important; max-width: 480px !important; flex: none !important; }' });
    await expect(badge).toBeVisible();
    const waiting = Number(await badge.textContent());
    expect(waiting).toBeGreaterThanOrEqual(2);
    let onBar = 0;
    for (const id of DROPPABLE) onBar += await bar.getByTestId(id).count();
    expect(onBar + waiting).toBe(DROPPABLE.length);
  });
});

// The screen is pinned to a desktop (a viewport resize on a touch machine would reset it and flip the shell to the phone one).
test.describe('list bar', () => {
test.use({ viewport: { width: 1440, height: 900 }, screen: { width: 1920, height: 1080 } });

test('the list bar has one View menu: Layout and Open stories', async ({ page }) => {
  await open(page);
  await page.keyboard.press('Escape');
  const bar = page.getByTestId('docked-bar');
  await expect(bar).toHaveAttribute('data-story', 'false');
  await expect(bar.getByRole('group', { name: 'Layout' })).toHaveCount(0);
  await bar.getByTestId('view-menu').click();
  const menu = page.getByRole('menu', { name: 'View' });
  await expect(menu.getByRole('menuitemradio', { name: 'Unread', exact: true })).toHaveCount(0);
  await menu.getByRole('menuitemradio', { name: 'Cards' }).click();
  await expect(bar.getByTestId('view-menu')).toHaveAttribute('aria-label', /^View: Cards/);
  await bar.getByTestId('view-menu').click();
  await expect(page.getByRole('menu', { name: 'View' }).getByRole('menuitemradio', { name: 'Cards' })).toHaveAttribute('aria-checked', 'true');
});
});
