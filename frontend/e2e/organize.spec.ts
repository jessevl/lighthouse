/**
 * Drag to organize, at desktop with a real mouse: a feed dropped on a folder, a folder
 * dropped between folders, a ticked stack dropped on a Feeds-view folder header, Undo, Alt+Down and the Feeds filter field.
 */
import { expect, test, type Page } from '@playwright/test';
import { openList, setupApp, type FeedCallBody } from './fixtures/mock-api';
import { DESKTOP } from './viewports';
import { must } from './fixtures/must';

test.use(DESKTOP);

type Call = { method: string; path: string; body: FeedCallBody };

async function openApp(page: Page) {
  const calls: Call[] = [];
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await setupApp(page, { theme: 'light' }, { feeds: { calls } });
  await page.goto('/');
  await openList(page);
  await expect(page.locator('article.lh-row[data-entry-id]').first()).toBeVisible();
  await page.waitForLoadState('networkidle');
  return calls;
}

const folderRow = (page: Page, id: number) => page.locator(`[data-testid="pane"] [data-folder-block="${id}"] .lh-pr-wrap`).first();
const puts = (calls: Call[], pattern: RegExp) => calls.filter((c) => c.method === 'PUT' && pattern.test(c.path));

const center = async (locator: ReturnType<Page['locator']>) => {
  const box = must(await locator.boundingBox());
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, top: box.y };
};

/** Press on `from` and move to `to` in steps; the caller releases. */
async function pickUp(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 10, from.y + 10, { steps: 3 });
  await page.mouse.move(to.x, to.y, { steps: 12 });
}

test.describe('Drag to organize', () => {
  test('a feed dropped on a collapsed folder opens it after 0.6 s, moves there, and Undo puts it back', async ({ page }) => {
    const calls = await openApp(page);
    const feed = page.getByTestId('pane').locator('.lh-pr.sub', { hasText: 'Harbor Gazette' });
    await expect(feed).toBeVisible();
    await expect(folderRow(page, 2).getByRole('button', { name: /Expand Tech/ })).toBeVisible();

    await pickUp(page, await center(feed), await center(folderRow(page, 2)));
    // The lift: a clone, and the dashed slot where the row was.
    await expect(page.locator('.lh-lifted')).toHaveCount(1);
    await expect(feed.locator('xpath=..')).toHaveAttribute('data-ghost', 'true');
    await expect(folderRow(page, 2)).toHaveAttribute('data-drop', 'true');
    await expect(folderRow(page, 2).getByRole('button', { name: /Collapse Tech/ })).toBeVisible({ timeout: 3000 });
    await page.mouse.up();

    await expect.poll(() => puts(calls, /^\/feeds\/2$/).some((c) => c.body.category_id === '2')).toBe(true);
    await expect(page.getByTestId('toast')).toContainText('Moved Harbor Gazette to Tech');
    await page.getByTestId('toast').getByRole('button', { name: 'Undo' }).click();
    await expect.poll(() => puts(calls, /^\/feeds\/2$/).some((c) => c.body.category_id === '1')).toBe(true);
    await expect(page.locator('.lh-lifted')).toHaveCount(0);
  });

  test('a folder dropped above another reorders them, and Undo restores the order', async ({ page }) => {
    const calls = await openApp(page);
    const news = await center(folderRow(page, 1));
    await pickUp(page, await center(folderRow(page, 2)), { x: news.x, y: news.top + 2 });
    await expect(page.locator('.lh-ins')).toHaveCount(1);
    await page.mouse.up();
    await expect.poll(() => puts(calls, /^\/categories\/order$/).length).toBe(1);
    // The mock has no positions, so the order starts A to Z: News, Tech.
    expect(puts(calls, /^\/categories\/order$/)[0].body.ids).toEqual(['2', '1']);
    await expect(page.getByTestId('toast')).toContainText('Moved Tech');
    await page.getByTestId('toast').getByRole('button', { name: 'Undo' }).click();
    await expect.poll(() => puts(calls, /^\/categories\/order$/).length).toBe(2);
    expect(puts(calls, /^\/categories\/order$/)[1].body.ids).toEqual(['1', '2']);
  });

  test('Esc cancels a drag and nothing is sent', async ({ page }) => {
    const calls = await openApp(page);
    const news = await center(folderRow(page, 1));
    await pickUp(page, await center(folderRow(page, 2)), { x: news.x, y: news.top + 2 });
    await expect(page.locator('.lh-lifted')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(page.locator('.lh-lifted')).toHaveCount(0);
    await page.mouse.up();
    expect(puts(calls, /^\/categories\/order$/)).toHaveLength(0);
  });

  test('Alt+Down on a focused folder moves it down', async ({ page }) => {
    const calls = await openApp(page);
    await folderRow(page, 1).locator('.lh-pr').focus();
    await page.keyboard.press('Alt+ArrowDown');
    await expect.poll(() => puts(calls, /^\/categories\/order$/).length).toBe(1);
    expect(puts(calls, /^\/categories\/order$/)[0].body.ids).toEqual(['2', '1']);
  });

  test('Feeds view: "/" focuses the filter, and a ticked stack drops on a folder header', async ({ page }) => {
    const calls = await openApp(page);
    await page.getByTestId('pane').getByRole('button', { name: 'Manage feeds', exact: true }).click();
    await expect(page.getByTestId('feeds-table')).toBeVisible();

    await page.keyboard.press('/');
    await expect(page.getByTestId('feeds-filter')).toBeFocused();
    await page.keyboard.type('compiler');
    await expect(page.locator('[data-testid="feed-row"]')).toHaveCount(1);
    await expect(page.getByTestId('folder-header')).toHaveCount(0);
    await page.getByTestId('feeds-filter').fill('');
    await expect(page.getByTestId('folder-header')).toHaveCount(2); // News and Tech

    const feedRow = (id: number) => page.locator(`[data-testid="feed-row"][data-feed-id="${id}"]`);
    await feedRow(1).getByRole('checkbox').click();
    await feedRow(2).getByRole('checkbox').click();
    const header = page.locator('[data-testid="folder-header"][data-folder-id="2"]');
    await pickUp(page, await center(feedRow(1).locator('.lh-tr-feed')), await center(header));
    await expect(page.locator('.lh-lifted-stack .lh-drag-n')).toHaveText('2');
    await expect(header).toContainText('drop to move here');
    await page.mouse.up();
    await expect.poll(() => puts(calls, /^\/feeds\/[12]$/).filter((c) => c.body.category_id === '2').length).toBe(2);
    await expect(page.getByTestId('toast')).toContainText('Moved The Daily Ledger and Harbor Gazette to Tech');
  });
});
