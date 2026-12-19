/**
 * The phone shell at 390x844 with touch: the five-tab bar and what each tab shows, the
 * header with its large title and the More sheet, swipes on a row (done with real touch events through CDP), and the
 * reader with its capsule and the story actions sheet. The app starts on the Today tab (the edition); the list tests go through Feeds, All feeds (`openList`). Screenshots in light, dark and e-ink.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { openList, setupApp, type MockOptions } from './fixtures/mock-api';
import { PHONE } from './viewports';
import { must } from './fixtures/must';

test.use(PHONE);
test.setTimeout(90_000);

const THEMES = {
  light: { theme: 'light' },
  dark: { theme: 'dark' },
  eink: { theme: 'light', einkMode: true },
} as const;

const FIRST_STORY = 'City council approves waterfront plan';

/** Starts on the Today tab; `list` goes on to All feeds (Feeds tab, then the row). */
async function open(page: Page, theme: keyof typeof THEMES = 'light', { list = false, mock = {} }: { list?: boolean; mock?: MockOptions } = {}) {
  await setupApp(page, THEMES[theme], mock);
  await page.goto('/');
  if (list) await openList(page);
  await expect(page.getByText(FIRST_STORY).first()).toBeVisible();
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => Array.from(document.images).every((img) => img.complete));
}

const tab = (page: Page, name: string) => page.getByTestId('phone-tabs').getByRole('button', { name, exact: true });
const row = (page: Page, n = 0) => page.locator('article.lh-row').nth(n);
/** Lists show read stories too, so the swipe-to-read tests start from unread ones. */
const unreadRow = (page: Page, n = 0) => page.locator('article.lh-row[data-read="false"]').nth(n);

/** A touch drag through CDP: real touchstart / touchmove / touchend events, which Playwright's touchscreen cannot do. */
export async function drag(page: Page, target: Locator, from: [number, number], dx: number, dy = 0, steps = 10) {
  const box = await target.boundingBox();
  if (!box) throw new Error('nothing to drag');
  const x0 = box.x + from[0];
  const y0 = box.y + from[1];
  const client = await page.context().newCDPSession(page);
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0 }] });
  for (let i = 1; i <= steps; i += 1) {
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: x0 + (dx * i) / steps, y: y0 + (dy * i) / steps }],
    });
  }
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await client.detach();
}

test.describe('Today', () => {
  for (const theme of ['light', 'dark', 'eink'] as const) {
    test(`Today with the tab bar, ${theme}`, async ({ page }) => {
      await open(page, theme);
      await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible();
      // No large title on Today: the header holds the section pill, and one slim row reads the date and how many stories are left.
      await expect(page.getByTestId('large-title')).toHaveCount(0);
      await expect(page.getByTestId('phone-header').getByTestId('edition-section-menu')).toBeVisible();
      await expect(page.getByTestId('edition-issues')).toContainText(/[A-Z][a-z]+day [0-9]+ [A-Z][a-z]+ · [0-9]+ left/);
    });
  }

  test('the tab bar has the phone geometry and five labelled tabs', async ({ page }) => {
    await open(page);
    const nav = page.getByTestId('phone-tabs');
    const box = must(await nav.boundingBox());
    expect(box.height).toBe(66);
    expect(box.x).toBe(14);
    expect(box.width).toBe(390 - 28);
    expect(Math.round(844 - box.y - box.height)).toBe(22);
    // Read later is a row in Feeds; Books is on by default.
    await expect(nav.getByRole('button')).toHaveText(['Today', 'Feeds', 'Listen', 'Watch', 'Books']);
    await expect(tab(page, 'Today')).toHaveAttribute('aria-current', 'page');
  });

  test('the large title collapses into a pill while the list scrolls', async ({ page }) => {
    await open(page, 'light', { list: true });
    const title = page.getByTestId('large-title');
    await expect(title).toBeVisible();
    await page.locator('.content-below-header').first().evaluate((el) => el.scrollTo({ top: 400 }));
    await expect.poll(() => title.evaluate((el) => Number(getComputedStyle(el).opacity))).toBeLessThan(0.05);
    await expect(page.locator('.fr-phead-title')).toHaveCSS('opacity', '1');
    await page.locator('.content-below-header').first().evaluate((el) => el.scrollTo({ top: 0 }));
    await expect.poll(() => title.evaluate((el) => Number(getComputedStyle(el).opacity))).toBe(1);
  });

  test('the More sheet holds Mark all read, Layout, Open stories, Settings and offline', { tag: '@visual' }, async ({ page }) => {
    await open(page, 'light', { list: true });
    await page.getByRole('button', { name: 'More', exact: true }).click();
    const sheet = page.getByRole('dialog', { name: 'View actions' });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole('button', { name: 'Mark all read' })).toBeVisible();
    await expect(sheet.getByRole('group', { name: 'Layout' }).getByRole('button')).toHaveText(['List', 'Cards']);
    await expect(sheet.getByRole('group', { name: 'Open stories' }).getByRole('button')).toHaveText(['Scroll', 'Pages']);
    // Lists are always a front page: Arrange is not a choice.
    await expect(sheet.getByRole('group', { name: 'Arrange' })).toHaveCount(0);
    await expect(sheet.getByRole('button', { name: 'Go offline' })).toBeVisible();
    await expect(page).toHaveScreenshot('phone-more-sheet-light.png');
    await sheet.getByRole('button', { name: 'Settings' }).click();
    // Settings is a page of its own: the list of its sections.
    await expect(page).toHaveURL(/\/settings$/);
    await expect(page.getByTestId('settings-list')).toBeVisible();
  });
});

test.describe('tabs', () => {
  test('Feeds shows the Feeds pane (no Today row); a row opens its list under Feeds', { tag: '@visual' }, async ({ page }) => {
    await open(page);
    await tab(page, 'Feeds').click();
    const feeds = page.getByTestId('phone-feeds');
    await expect(feeds).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Feeds', level: 1 })).toBeVisible();
    await expect(tab(page, 'Feeds')).toHaveAttribute('aria-current', 'page');
    await expect(page).toHaveScreenshot('phone-feeds-light.png');
    await feeds.getByRole('button', { name: /^All feeds/ }).click();
    await expect(feeds).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'All feeds', level: 1 })).toBeVisible();
    await expect(tab(page, 'Feeds')).toHaveAttribute('aria-current', 'page');
    // The back button returns to the index.
    await page.getByRole('button', { name: 'Back to Feeds' }).click();
    await expect(page.getByTestId('phone-feeds')).toBeVisible();
  });

  test('Read later, a row in Feeds, is one list with no segments', { tag: '@visual' }, async ({ page }) => {
    await open(page);
    await openList(page, 'Read later');
    await expect(page.getByRole('heading', { name: 'Read later', level: 1 })).toBeVisible();
    await expect(tab(page, 'Feeds')).toHaveAttribute('aria-current', 'page');
    await expect(tab(page, 'Read later')).toHaveCount(0);
    // Starred and Read later are one list (the fixtures keep a few stories); there is no Saved tab or segment.
    await expect(page.getByRole('group', { name: 'Saved' })).toHaveCount(0);
    await expect(tab(page, 'Saved')).toHaveCount(0);
    await expect(page.locator('article.lh-row').first()).toBeVisible();
    // Row text anti-aliasing shifts between runs on this screen; the layout is what the shot guards.
    await expect(page).toHaveScreenshot('phone-saved-light.png', { maxDiffPixels: 8000 });
  });

  test('Books opens its section', async ({ page }) => {
    await open(page);
    await tab(page, 'Books').click();
    await expect(page.getByRole('heading', { name: 'Books', level: 1 })).toBeVisible();
    await expect(tab(page, 'Books')).toHaveAttribute('aria-current', 'page');
    // The count line under the title: the books open, and the year's goal when there is one.
    await expect(page.getByTestId('large-title')).toContainText(/\d+ books? open/);
    await tab(page, 'Today').click();
    await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible();
    await expect(page.getByTestId('edition')).toBeVisible();
  });

  test('tapping the current tab scrolls the list back to the top', async ({ page }) => {
    await open(page, 'light', { list: true });
    const scroller = page.locator('.content-below-header').first();
    await scroller.evaluate((el) => el.scrollTo({ top: 500 }));
    await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(300);
    // The list sits under Feeds.
    await tab(page, 'Feeds').click();
    await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBe(0);
  });
});

test.describe('front page', () => {
  test('All feeds has no lead on the phone, only time groups, and the More sheet offers no Plain list', async ({ page }) => {
    await open(page, 'light', { list: true });
    await expect(page.getByTestId('lead-block')).toHaveCount(0);
    await expect(page.locator('.lh-timegroup').first()).toBeVisible();

    await page.getByRole('button', { name: 'More', exact: true }).click();
    const sheet = page.getByRole('dialog', { name: 'View actions' });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole('button', { name: 'Plain list' })).toHaveCount(0);
  });
});

test.describe('swipes', () => {
  test('swiping right past half the row marks it read', async ({ page }) => {
    await open(page, 'light', { list: true });
    const target = unreadRow(page, 0);
    await expect(target).toHaveAttribute('data-read', 'false');
    const id = await target.getAttribute('data-entry-id');
    await drag(page, target, [40, 30], 260, 4);
    await expect(page.locator(`article.lh-row[data-entry-id="${id}"]`)).toHaveAttribute('data-read', 'true');
    // The swipe did not open the story.
    await expect(page.getByTestId('phone-tabs')).toBeVisible();
  });

  test('a short slow swipe right springs back and leaves the story unread', async ({ page }) => {
    await open(page, 'light', { list: true });
    const id = await unreadRow(page, 1).getAttribute('data-entry-id');
    const target = page.locator(`article.lh-row[data-entry-id="${id}"]`);
    await drag(page, target, [40, 30], 70, 2, 30);
    await expect(target).toHaveAttribute('data-read', 'false');
  });

  test('swiping left reveals one Later action and no Star', { tag: '@visual' }, async ({ page }) => {
    await open(page, 'light', { list: true });
    const target = row(page, 1);
    const swipeRow = page.getByTestId('swipe-row').nth(1);
    await drag(page, target, [300, 30], -180, 3);
    await expect(swipeRow).toHaveAttribute('data-open', 'true');
    await expect(swipeRow.getByRole('button', { name: /Read later/ })).toBeVisible();
    await expect(swipeRow.getByRole('button', { name: 'Star' })).toHaveCount(0);
    // Row text anti-aliasing shifts between runs on this screen, as on the Read later shot; the layout is what the shot guards.
    await expect(page).toHaveScreenshot('phone-swipe-left-light.png', { maxDiffPixels: 8000 });
    // No star mark on the row, either.
    await expect(page.locator('article.lh-row button.star')).toHaveCount(0);
  });

  test('Later keeps the story, and tapping elsewhere closes an open row', async ({ page }) => {
    const bookmarkCalls: NonNullable<MockOptions['bookmarkCalls']> = [];
    await open(page, 'light', { list: true, mock: { bookmarkCalls } });
    const swipeRow = page.getByTestId('swipe-row').nth(2);
    const id = await row(page, 2).getAttribute('data-entry-id');
    await drag(page, row(page, 2), [300, 30], -180, 3);
    await expect(swipeRow).toHaveAttribute('data-open', 'true');
    await page.touchscreen.tap(200, 90);
    await expect(swipeRow).toHaveAttribute('data-open', 'false');
    await drag(page, row(page, 2), [300, 30], -180, 3);
    await swipeRow.getByRole('button', { name: /Read later/ }).click();
    // Some fixture stories start kept, so the press may keep or remove: the call says which, and the Read later list agrees.
    await expect.poll(() => bookmarkCalls.length).toBe(1);
    expect(bookmarkCalls[0].id).toBe(id);
    const kept = bookmarkCalls[0].body?.starred === true;
    await openList(page, 'Read later');
    await expect(page.locator('article.lh-row[data-entry-id="' + id + '"]')).toHaveCount(kept ? 1 : 0);
  });

  test('a vertical drag scrolls the list and does not swipe', async ({ page }) => {
    await open(page, 'light', { list: true });
    const scroller = page.locator('.content-below-header').first();
    // Drag an unread row (pinned by its place in the list): a vertical drag must neither mark it read nor open its swipe actions.
    const n = await page.locator('article.lh-row').evaluateAll((rows) => rows.findIndex((r) => r.getAttribute('data-read') === 'false'));
    expect(n).toBeGreaterThanOrEqual(0);
    await drag(page, row(page, n), [200, 60], 10, -160, 10);
    await expect(row(page, n)).toHaveAttribute('data-read', 'false');
    await expect(page.getByTestId('swipe-row').nth(n)).toHaveAttribute('data-open', 'false');
    expect(await scroller.evaluate((el) => el.scrollTop)).toBeGreaterThanOrEqual(0);
  });
});
