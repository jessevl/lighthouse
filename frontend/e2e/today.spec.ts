/**
 * The article list (All feeds; Today is the edition, see edition.spec.ts): the narrow rows on the phone, the density toggle, Continue,
 * Mark all read, and a 1000-story fixture that must stay windowed. All feeds is a front page, so the shots show its lead and time groups; their behaviour is views.spec's (desktop) and phone.spec's.
 * Screenshots in light, dark and e-ink at desktop and phone (the file keeps its name so the baselines keep theirs).
 */
import { expect, test, type Page } from '@playwright/test';
import { openList, setupApp } from './fixtures/mock-api';
import { PHONE, forEachViewport } from './viewports';
import { KEYS } from '../src/lib/storage-keys';
import { must } from './fixtures/must';

const THEMES = {
  light: { theme: 'light' },
  dark: { theme: 'dark' },
  eink: { theme: 'light', einkMode: true },
} as const;

const FIRST_STORY = 'City council approves waterfront plan';

async function settle(page: Page) {
  await expect(page.getByText(FIRST_STORY).first()).toBeVisible();
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
  // Images decode after the first paint: wait for every picture in the list.
  await page.waitForFunction(() => Array.from(document.images).every((img) => img.complete));
}

forEachViewport((viewport) => {
  for (const theme of ['light', 'dark', 'eink'] as const) {
    // Shot on desktop in all three themes and on the phone in light only.
    test(`All feeds, ${viewport}, ${theme}`, { tag: (viewport === 'desktop' || theme === 'light') ? '@visual' : undefined }, async ({ page }) => {
      await setupApp(page, THEMES[theme]);
      await page.goto('/');
      await openList(page);
      await settle(page);
      if (viewport === 'desktop') await page.mouse.move(700, 900);
      // On the phone the rows' text anti-aliasing shifts from run to run (no pixel of layout moves), as on phone.spec's Read later shot.
      if (viewport === 'desktop' || theme === 'light') await expect(page).toHaveScreenshot(`today-${viewport}-${theme}.png`, viewport === 'phone' ? { maxDiffPixels: 8000 } : {});
    });
  }
});

test.describe('desktop rules', () => {
  test.use({ viewport: { width: 1440, height: 920 }, screen: { width: 1440, height: 920 } });

  test('opening a story puts the narrow list beside it with a coral selection ring', { tag: '@visual' }, async ({ page }) => {
    await setupApp(page, THEMES.light);
    await page.goto('/');
    await openList(page);
    await settle(page);
    await page.locator('article.lh-row').first().click();
    const selected = page.locator('article.lh-row[data-selected="true"]');
    await expect(selected).toHaveCount(1);
    await expect(selected).toHaveAttribute('data-wide', 'false');
    await page.mouse.move(700, 900);
    await page.waitForLoadState('networkidle');
    // Only the list column: the story beside it belongs to the reader's own specs.
    // The bar's text over the backdrop blur flips between LCD and grey anti-aliasing from run to run (as in shell.spec).
    await expect(page.locator('.lh-stage-list')).toHaveScreenshot('list-beside-story.png', { maxDiffPixels: 2500 });
  });

  for (const [density, height] of [['comfortable', 80], ['compact', 54], ['roomy', 96]] as const) {
    test(`density ${density}: rows are ${height}px`, { tag: density === 'compact' ? '@visual' : undefined }, async ({ page }) => {
      await setupApp(page, { ...THEMES.light, density });
      await page.goto('/');
      await openList(page);
      await settle(page);
      const row = page.locator('article.lh-row').first();
      await expect(row).toBeVisible();
      expect(must(await row.boundingBox()).height).toBeCloseTo(height, 0);
      // The All feeds row (the Today row above it has two lines).
      const pane = await page.getByTestId('pane').locator('.lh-pr').filter({ hasText: /^All feeds/ }).first().boundingBox();
      expect(must(pane).height).toBeCloseTo(density === 'compact' ? 28 : density === 'roomy' ? 34 : 32, 0);
      if (density === 'compact') await expect(page.locator('.lh-stage-list')).toHaveScreenshot('today-compact.png');
    });
  }

  test('a thousand stories stay windowed', async ({ page }) => {
    await setupApp(page, THEMES.light, { manyEntries: 1000 });
    await page.goto('/');
    await openList(page);
    await settle(page);
    const rows = page.locator('article.lh-row');
    const scroller = page.locator('.content-below-header').first();
    let previous = 0;
    for (let i = 0; i < 8; i++) {
      await scroller.evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
      await page.waitForTimeout(400);
      const height = await scroller.evaluate((el) => el.scrollHeight);
      if (height === previous) break;
      previous = height;
    }
    // More than the first page was loaded and scrolled through, yet only a screenful of rows is in the DOM.
    expect(previous).toBeGreaterThan(150 * 80);
    const count = await rows.count();
    expect(count).toBeGreaterThan(3);
    expect(count).toBeLessThan(60);
  });
});

test.describe('phone rules', () => {
  test.use(PHONE);

  test('rows are 74px, with the narrow geometry', async ({ page }) => {
    await setupApp(page, THEMES.light);
    await page.goto('/');
    await openList(page);
    await settle(page);
    const row = page.locator('article.lh-row').first();
    await expect(row).toHaveAttribute('data-wide', 'false');
    expect(must(await row.boundingBox()).height).toBeCloseTo(74, 0);
  });
});

test.describe('delights (Continue, reading week, Mark all read)', () => {
  test.use({ viewport: { width: 1440, height: 920 }, screen: { width: 1440, height: 920 } });

  test('Continue lists a started story on All feeds and opens it', async ({ page }) => {
    await setupApp(page, THEMES.light);
    await page.addInitScript(
      ([progressKey, blob]) => localStorage.setItem(progressKey, blob),
      [
        KEYS.storyProgress,
        JSON.stringify([{ id: '1005', fraction: 0.4, updatedAt: Date.now(), title: 'Local bakery wins national bread award', feedId: 1, feedTitle: 'Feed', readingTime: 10 }]),
      ],
    );
    await page.goto('/');
    await openList(page);
    await settle(page);
    const cont = page.getByTestId('continue-row');
    await expect(cont).toBeVisible();
    await expect(cont).toContainText('Continue ·');
    await expect(cont.locator('[data-kind="story"]')).toHaveCount(1);
    await expect(cont).toContainText('6 min');
    // Not an `article.lh-row`: the list counts stay as they were.
    await expect(cont.locator('article')).toHaveCount(0);
    await cont.locator('[data-kind="story"]').click();
    // The story opens beside the list.
    await expect(page.getByRole('heading', { name: /Local bakery wins national bread award/ }).first()).toBeVisible();
  });

  // The reading-week card moved to the edition's end page (edition.spec.ts covers it, with and without reading time).
  test('with nothing read there is no Continue story', async ({ page }) => {
    await setupApp(page, THEMES.light);
    await page.goto('/');
    await openList(page);
    await settle(page);
    // No story was started; the fixture's books may still be in progress.
    await expect(page.locator('[data-testid="continue-row"] [data-kind="story"]')).toHaveCount(0);
  });

  test('Mark all read in every story: dots go, the rows keep their place, Undo brings the dots back', async ({ page }) => {
    await setupApp(page, THEMES.light);
    await page.goto('/');
    await openList(page);
    await settle(page);
    // A list shows read stories too (docs/product.md, Feeds): marking them all read steps them back instead of removing them.
    const rows = page.locator('article.lh-row');
    const unread = page.locator('article.lh-row[data-read="false"]');
    const before = await rows.count();
    expect(before).toBeGreaterThan(3);
    expect(await unread.count()).toBeGreaterThan(0);
    await page.getByRole('button', { name: 'Mark all read' }).click();
    await expect(page.locator('article.lh-row .lh-ud:not(.rd)')).toHaveCount(0);
    await expect(unread).toHaveCount(0);
    await expect(rows).toHaveCount(before);
    await expect(page.getByTestId('empty-caught-up')).toHaveCount(0);
    await page.getByTestId('toast').getByRole('button', { name: 'Undo' }).click();
    await expect(unread.first()).toBeVisible();
  });

  test('Mark all read in Unread only: dots go, rows slide away, caught up shows, Undo brings them back', async ({ page }) => {
    await setupApp(page, THEMES.light);
    await page.goto('/');
    await openList(page);
    await page.getByTestId('docked-bar').getByTestId('view-menu').click();
    await page.getByRole('menu', { name: 'View' }).getByRole('menuitemradio', { name: /^Unread only/ }).click();
    await expect(page.locator('article.lh-row[data-read="true"]')).toHaveCount(0);
    await settle(page);
    const rows = page.locator('article.lh-row');
    const before = await rows.count();
    expect(before).toBeGreaterThan(3);
    await page.getByRole('button', { name: 'Mark all read' }).click();
    await expect(page.locator('article.lh-row .lh-ud:not(.rd)')).toHaveCount(0);
    await expect(page.getByTestId('empty-caught-up')).toBeVisible();
    await expect(page.getByTestId('empty-caught-up')).toContainText('All caught up');
    await expect(rows).toHaveCount(0);
    await page.getByTestId('toast').getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByTestId('empty-caught-up')).toHaveCount(0);
    await expect(rows.first()).toBeVisible();
  });
});
