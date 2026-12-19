/**
 * Selection pill, context menus and Mark all read with Undo, at desktop.
 * Shift-click ranges, the pill's actions, the keyboard model of the menus, the feed hue, and Undo without any browser dialog.
 */
import { expect, test, type Page } from '@playwright/test';
import { openList, setupApp } from './fixtures/mock-api';
import { DESKTOP } from './viewports';
import { must } from './fixtures/must';

test.use(DESKTOP);

const THEMES = {
  light: { theme: 'light' },
  dark: { theme: 'dark' },
  eink: { theme: 'light', einkMode: true },
} as const;

const rows = (page: Page) => page.locator('article.lh-row[data-entry-id]');

async function open(page: Page, theme: keyof typeof THEMES = 'light') {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await setupApp(page, THEMES[theme]);
  await page.goto('/');
  await openList(page);
  await expect(rows(page).first()).toBeVisible();
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => Array.from(document.images).every((img) => img.complete));
}

/** Ctrl-click the first row, then Shift-click the fourth: four stories picked. */
async function pickFour(page: Page, eink = false) {
  // E-ink pages the list and its first page holds the Continue row and the lead cards with one row: the picks are on page 2.
  if (eink) await page.getByTestId('eink-pager').getByRole('button', { name: 'Next' }).click();
  await rows(page).nth(0).click({ modifiers: ['ControlOrMeta'] });
  await rows(page).nth(3).click({ modifiers: ['Shift'] });
  await expect(page.getByTestId('selection-count')).toHaveText('4');
}

test.describe('selection pill', () => {
  test('Shift-click picks a range and the pill counts it; Esc clears', async ({ page }) => {
    await open(page);
    await pickFour(page);
    await expect(page.getByTestId('selection-pill')).toContainText('selected');
    await expect(page.locator('article.lh-row[data-picked="true"]')).toHaveCount(4);
    await expect(page.getByRole('button', { name: /Listen to 4/ })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('selection-pill')).toHaveCount(0);
  });

  test('Mark read marks the picked stories and offers Undo', async ({ page }) => {
    await open(page);
    await pickFour(page);
    // Judge the four picked rows, not a count of rendered rows: the list is windowed, so its row count moves with the layout.
    const picked = rows(page).and(page.locator('[data-picked="true"]'));
    await expect(picked).toHaveCount(4);
    // A list shows read stories too (docs/product.md, Feeds), so the four picks mix read and unread ones: note which were unread.
    const before = await picked.evaluateAll((els) => els.map((el) => ({ id: el.getAttribute('data-entry-id'), read: el.getAttribute('data-read') === 'true' })));
    const unread = before.filter((r) => !r.read).map((r) => r.id);
    const read = before.filter((r) => r.read).map((r) => r.id);
    expect(unread.length, 'the picks hold unread stories to mark').toBeGreaterThan(0);
    const row = (id: string | null) => page.locator(`article.lh-row[data-entry-id="${id}"]`);
    await page.getByTestId('selection-pill').getByRole('button', { name: 'Mark read' }).click();
    await expect(page.getByTestId('selection-pill')).toHaveCount(0);
    const toast = page.getByTestId('toast');
    await expect(toast).toContainText('Marked 4 stories read');
    for (const { id } of before) await expect(row(id)).toHaveAttribute('data-read', 'true');
    // Undo puts back exactly the stories that were unread, and leaves the ones already read alone.
    await toast.getByRole('button', { name: 'Undo' }).click();
    for (const id of unread) await expect(row(id)).toHaveAttribute('data-read', 'false');
    for (const id of read) await expect(row(id)).toHaveAttribute('data-read', 'true');
  });

  for (const theme of ['light', 'dark', 'eink'] as const) {
    // Shot in light only; the pill is the same shape in every theme.
    test(`pill, ${theme}`, { tag: theme === 'light' ? '@visual' : undefined }, async ({ page }) => {
      await open(page, theme);
      await pickFour(page, theme === 'eink');
      await page.mouse.move(700, 20);
      await expect(page.locator('.lh-stage-list, [data-testid="story-list"]').first()).toBeVisible();
      if (theme === 'light') await expect(page.getByTestId('selection-pill')).toHaveScreenshot(`menus-pill-${theme}.png`);
    });
  }
});

test.describe('menus', () => {
  test('the article menu is keyboard navigable and its feed submenu opens one level down', async ({ page }) => {
    await open(page);
    const row = rows(page).nth(1);
    const id = await row.getAttribute('data-entry-id');
    await row.click({ button: 'right' });
    const menu = page.getByRole('menu', { name: 'Article actions' });
    await expect(menu).toBeVisible();
    const focused = () => page.evaluate(() => document.activeElement?.getAttribute('data-mi-id'));
    // The quick row is Read later, Listen, Share.
    await expect.poll(focused).toBe('later');
    await page.keyboard.press('ArrowDown');
    await expect.poll(focused).toBe('listen');
    await page.keyboard.press('ArrowUp');
    await expect.poll(focused).toBe('later');
    await page.keyboard.press('End');
    await expect.poll(focused).toBe('feed');
    await page.keyboard.press('ArrowRight');
    const sub = page.getByRole('menu', { name: /^Feed · / });
    await expect(sub).toBeVisible();
    await expect.poll(focused).toBe('feed-read');
    await page.keyboard.press('Escape');
    await expect(sub).toHaveCount(0);
    await expect(menu).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(page.locator(`article.lh-row[data-entry-id="${id}"]`)).toBeFocused();
  });

  test('Mark everything above as read marks the compact lead and the rows above only', async ({ page }) => {
    await open(page);
    const ids = await rows(page).evaluateAll((els) => els.slice(0, 4).map((el) => el.getAttribute('data-entry-id')));
    // All feeds is a front page: the lead sits above the rows, so it is "above" too.
    const lead = page.getByTestId('lead-block');
    await expect(lead.locator('.lh-lc .ttl')).not.toHaveClass(/\brd\b/);
    // A menu closes when the list scrolls: bring the row into view first.
    await rows(page).nth(2).scrollIntoViewIfNeeded();
    await rows(page).nth(2).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Mark everything above as read' }).click();
    await expect(page.getByTestId('toast')).toContainText('above read');
    // The mock alternates read and unread: the unread row above (ids[1]) is marked, the unread row below the one clicked (ids[3]) is not.
    await expect(page.locator(`article.lh-row[data-entry-id="${ids[1]}"]`)).toHaveAttribute('data-read', 'true');
    await expect(page.locator(`article.lh-row[data-entry-id="${ids[3]}"]`)).toHaveAttribute('data-read', 'false');
    await expect(lead.locator('.lh-lc .ttl')).toHaveClass(/\brd\b/);
  });

  for (const theme of ['light', 'eink'] as const) {
    // Shot in light only.
    test(`article menu, ${theme}`, { tag: theme === 'light' ? '@visual' : undefined }, async ({ page }) => {
      await open(page, theme);
      // E-ink's first page holds one row.
      await rows(page).nth(theme === 'eink' ? 0 : 1).click({ button: 'right', position: { x: 120, y: 30 } });
      const menu = page.getByRole('menu', { name: 'Article actions' });
      await expect(menu).toBeVisible();
      if (theme === 'light') await expect(menu).toHaveScreenshot(`menus-article-${theme}.png`);
    });

    // Shot in light only.
    test(`feed menu, ${theme}`, { tag: theme === 'light' ? '@visual' : undefined }, async ({ page }) => {
      await open(page, theme);
      await page.getByTestId('pane').locator('.lh-pr.sub').first().click({ button: 'right' });
      const menu = page.getByRole('menu').first();
      await expect(menu).toContainText('Mark all as read');
      if (theme === 'light') await expect(menu).toHaveScreenshot(`menus-feed-${theme}.png`);
    });
  }

  test('picking a hue in the feed menu tints the favicon ring in the pane', async ({ page }) => {
    await open(page);
    const row = page.getByTestId('pane').locator('.lh-pr-wrap').filter({ has: page.locator('.lh-pr.sub') }).first();
    await row.locator('.lh-pr').click({ button: 'right' });
    await page.getByRole('menuitemradio', { name: 'Blue' }).click();
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(row.locator('.lh-fav')).toHaveAttribute('data-hue', 'blue');
    expect(await row.locator('.lh-fav').evaluate((el) => (el as HTMLElement).style.boxShadow)).toContain('--hue-blue-stroke');
  });

  test('Unfollow asks in an in-app dialog, never window.confirm', async ({ page }) => {
    await open(page);
    let dialogs = 0;
    page.on('dialog', (d) => {
      dialogs += 1;
      void d.dismiss();
    });
    await page.getByTestId('pane').locator('.lh-pr.sub').first().click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Unfollow' }).click();
    await expect(page.getByTestId('unfollow-feed-dialog')).toBeVisible();
    expect(dialogs).toBe(0);
  });
});

test.describe('Mark all read', () => {
  test('Undo toast with no dialog; Undo brings the unread dots back', { tag: '@visual' }, async ({ page }) => {
    await open(page);
    let dialogs = 0;
    page.on('dialog', (d) => {
      dialogs += 1;
      void d.dismiss();
    });
    const dots = page.locator('article.lh-row .lh-ud:not(.rd)');
    // The Continue row arrives late and moves the page break, so count the rows once it is in.
    await expect(page.getByRole('region', { name: 'Continue' })).toBeVisible();
    await page.waitForLoadState('networkidle');
    const before = await dots.count();
    const unreadBefore = await page.getByTestId('stage-count').textContent();
    expect(before).toBeGreaterThan(0);
    await page.getByRole('button', { name: 'Mark all read' }).click();
    const toast = page.getByTestId('toast');
    await expect(toast).toContainText(/Marked \d+ stories read/);
    await expect(dots).toHaveCount(0);
    await expect(toast).toHaveScreenshot('menus-toast-light.png');
    await toast.getByRole('button', { name: 'Undo' }).click();
    // The list is windowed and re-measures with the Continue row back, so the rendered rows can differ: the count in the bar says everything came back.
    await expect(page.getByTestId('stage-count')).toHaveText(must(unreadBefore));
    await expect(dots.first()).toBeVisible();
    await expect(page.getByTestId('toast')).toHaveCount(0);
    expect(dialogs).toBe(0);
  });
});
