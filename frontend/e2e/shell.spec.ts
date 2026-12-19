/**
 * Desktop shell: the rail on the canvas, the pane and the stage in one card, the docked bar, the pane's heading row
 * level with the docked bar (the section named once), the pane tucking into the rail while a story is open, the pane shortcut, every rail and pane destination, and the keyboard shortcut sheet (`?`) and `,` for Settings. Desktop only. Screenshots in light, dark and e-ink.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { openList, setupApp } from './fixtures/mock-api';
import { DESKTOP } from './viewports';

test.use(DESKTOP);

const THEMES = {
  light: { theme: 'light' },
  dark: { theme: 'dark' },
  eink: { theme: 'light', einkMode: true },
} as const;

const FIRST_STORY = 'City council approves waterfront plan';

async function open(page: Page, theme: keyof typeof THEMES) {
  await setupApp(page, THEMES[theme]);
  await page.goto('/');
  await openList(page);
  await expect(page.getByText(FIRST_STORY).first()).toBeVisible();
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
}

const rail = (page: Page) => page.getByTestId('rail');
const pane = (page: Page) => page.getByTestId('pane');
const title = (page: Page) => page.getByTestId('stage-title');
const box = async (locator: Locator) => {
  const found = await locator.boundingBox();
  if (!found) throw new Error('not laid out');
  return found;
};

for (const theme of ['light', 'dark', 'eink'] as const) {
  // E-ink is not shot here: reader.spec and today.spec carry the e-ink look.
  test(`Home: rail, pane, stage and docked bar, ${theme}`, { tag: theme !== 'eink' ? '@visual' : undefined }, async ({ page }) => {
    await open(page, theme);
    await expect(title(page)).toHaveText('All feeds');
    await expect(page.getByTestId('desktop-shell')).toHaveAttribute('data-pane', 'docked');
    // The pane's Read later count arrives with the quiet sync 5 s after launch: wait for it, so the shot does not depend on timing.
    await expect(pane(page)).toContainText(/Read later\s*8/, { timeout: 15_000 });
    await page.mouse.move(700, 880);
    if (theme !== 'eink') await expect(page).toHaveScreenshot(`home-${theme}.png`);
  });

  // E-ink is not shot here: reader.spec carries the e-ink look.
  test(`Story open: the pane tucks into the rail, ${theme}`, { tag: theme !== 'eink' ? '@visual' : undefined }, async ({ page }) => {
    await open(page, theme);
    await page.getByText(FIRST_STORY).first().click();
    await expect(page.getByRole('heading', { name: new RegExp(FIRST_STORY) }).first()).toBeVisible();
    if (theme !== 'eink') {
      // E-ink opens the story as a full-screen overlay instead.
      await expect(page.getByTestId('desktop-shell')).toHaveAttribute('data-pane', 'tucked');
      await expect(pane(page)).toHaveCount(0);
    }
    await page.mouse.move(700, 880);
    // The pane's column (the second: rail, pane, stage) slides shut over 320 ms: wait for it to land before the shot.
    await expect
      .poll(() => page.getByTestId('desktop-shell').evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ')[1]))
      .toBe('0px');
    await page.waitForLoadState('networkidle');
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(1500);
    // Text on a backdrop blur (the docked bar, the story header) anti-aliases differently from run to run: flatten the blur for the shot.
    await page.addStyleTag({ content: '*, *::before, *::after { -webkit-backdrop-filter: none !important; backdrop-filter: none !important; }' });
    // Header text still flips between LCD and grey anti-aliasing from run to run (about 1k pixels): allow for it.
    if (theme !== 'eink') await expect(page).toHaveScreenshot(`story-${theme}.png`, { maxDiffPixels: 2500 });
  });
}

test('the pane shortcut floats the pane over an open story and Escape closes it', async ({ page }) => {
  await open(page, 'light');
  await page.getByText(FIRST_STORY).first().click();
  await expect(page.getByTestId('desktop-shell')).toHaveAttribute('data-pane', 'tucked');
  await page.mouse.move(700, 880);

  await page.keyboard.press('Control+Backslash');
  const floating = page.getByTestId('floating-pane');
  await expect(floating).toHaveAttribute('data-shown', 'true');
  await expect(floating.getByRole('heading', { name: 'Feeds' })).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(floating).toHaveCount(0);

  // Hovering the rail brings it back, too.
  await rail(page).hover();
  await expect(page.getByTestId('floating-pane')).toHaveAttribute('data-shown', 'true');
});

test("the rail stands on the canvas, the docked pane is the card's left part, and the floating pane runs the card's height", async ({ page }) => {
  await open(page, 'light');
  // The rail's icons occlude with the canvas it stands on (Frameer's Rail reads --rail-surface).
  const canvas = await page.getByTestId('desktop-shell').evaluate((frame) => getComputedStyle(frame).getPropertyValue('--canvas').trim());
  expect(await rail(page).evaluate((el) => getComputedStyle(el).getPropertyValue('--icon-bg').trim())).toBe(canvas);
  // The pane begins where the rail ends and the stage where the pane ends: one card, no gap.
  const railBox = await box(rail(page));
  const paneBox = await box(page.locator('.lh-side-pane'));
  const stageBox = await box(page.locator('.lh-stage'));
  expect(paneBox.x).toBe(railBox.x + railBox.width);
  expect(stageBox.x).toBe(paneBox.x + paneBox.width);

  await page.getByText(FIRST_STORY).first().click();
  await expect(page.getByTestId('desktop-shell')).toHaveAttribute('data-pane', 'tucked');
  await page.mouse.move(700, 880);
  await page.keyboard.press('Control+Backslash');
  const floating = page.getByTestId('floating-pane');
  await expect(floating).toHaveAttribute('data-shown', 'true');
  // It slides out from the card's left edge and runs its height (the video window's 16:9 class once cut it short).
  await expect.poll(async () => (await floating.boundingBox())?.x).toBe(62);
  expect((await box(floating)).height).toBe((await box(page.locator('.lh-stage'))).height);
  // Its heading row is level with the stage's bar, as the docked pane's is.
  const head = await box(floating.getByTestId('pane-head'));
  const bar = await box(page.getByTestId('docked-bar'));
  expect(head.y).toBe(bar.y);
  expect(head.height).toBe(bar.height);
});

test("the pane's heading row is the bar's left part: same height, one hairline, the section named once", async ({ page }) => {
  await open(page, 'light');
  const head = pane(page).getByTestId('pane-head');
  await expect(head.getByRole('heading', { name: 'Feeds', level: 2 })).toBeVisible();
  await expect(head.getByRole('button', { name: 'Follow a site' })).toBeVisible();
  await expect(head.getByTestId('pane-minimise')).toBeVisible();
  const bar = page.getByTestId('docked-bar');
  const headBox = await box(head);
  const barBox = await box(bar);
  // Level with the bar, the same height, and touching it: the hairline under both runs on at one height.
  expect(headBox.y).toBe(barBox.y);
  expect(headBox.height).toBe(barBox.height);
  // Only the pane's 1 px edge (where the stage begins) between them.
  expect(barBox.x - (headBox.x + headBox.width)).toBeGreaterThanOrEqual(0);
  expect(barBox.x - (headBox.x + headBox.width)).toBeLessThanOrEqual(1);
  const line = (el: Locator) => el.evaluate((node) => getComputedStyle(node).borderBottomColor);
  expect(await line(head)).toBe(await line(page.locator('[data-docked-bar]')));
  // The bar names the view, not the section the pane's row already names.
  await expect(title(page)).toHaveText('All feeds');

  // Collapsed, the pane floats with the same row, and the bar names the section again where it would have.
  await pane(page).getByRole('button', { name: 'Manage feeds', exact: true }).click();
  await expect(title(page)).toHaveText('Manage feeds');
  await page.keyboard.press('Control+Backslash');
  await expect(page.getByTestId('desktop-shell')).toHaveAttribute('data-pane', 'tucked');
  await expect(title(page)).toHaveText('Feeds');
  await page.keyboard.press('Control+Backslash');
  await expect(page.getByTestId('desktop-shell')).toHaveAttribute('data-pane', 'docked');
});

test('the pane shortcut collapses and restores the docked pane', async ({ page }) => {
  await open(page, 'light');
  await expect(pane(page)).toBeVisible();
  await page.keyboard.press('Control+Backslash');
  await expect(page.getByTestId('desktop-shell')).toHaveAttribute('data-pane', 'tucked');
  await expect(pane(page)).toHaveCount(0);
  await page.keyboard.press('Control+Backslash');
  await expect(page.getByTestId('desktop-shell')).toHaveAttribute('data-pane', 'docked');
  await expect(pane(page)).toBeVisible();
});

test('every rail and pane destination navigates', async ({ page }) => {
  await open(page, 'light');
  const row = async (name: RegExp, expected: string) => {
    // Today has no pane: leave it by the rail's Feeds button first. Where the pane is tucked, its show button floats it, and following a row closes it again.
    if (await page.getByTestId('edition').isVisible()) await rail(page).getByRole('button', { name: 'Feeds', exact: true }).click();
    if (!(await pane(page).isVisible())) await page.getByTestId('rail-show-pane').click();
    await pane(page).getByRole('button', { name }).click();
    await expect(title(page)).toHaveText(expected);
    await expect(pane(page).getByRole('button', { name })).toHaveAttribute('aria-current', 'page');
  };

  await row(/^Read later/, 'Read later');
  // No Starred row (Read later is the kept list); Today is a rail section.
  await row(/^All feeds/, 'All feeds');
  await row(/^Harbor Gazette/, 'Harbor Gazette');
  await row(/^Tech/, 'Tech');

  await rail(page).getByRole('button', { name: 'Books', exact: true }).click();
  // The pane's heading row names Books; the bar starts below it, at the current row.
  await expect(pane(page).getByTestId('pane-head')).toContainText('Books');
  await expect(title(page)).toHaveText('Reading now');
  await expect(rail(page).getByRole('button', { name: 'Books', exact: true })).toHaveAttribute('aria-current', 'page');

  await rail(page).getByRole('button', { name: 'Today', exact: true }).click();
  await expect(page.getByTestId('edition-bar')).toContainText('Today');
  await expect(rail(page).getByRole('button', { name: 'Today', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByTestId('rail-show-pane')).toHaveCount(0);

  await rail(page).getByRole('button', { name: 'Feeds', exact: true }).click();
  await expect(rail(page).getByRole('button', { name: 'Feeds', exact: true })).toHaveAttribute('aria-current', 'page');
});

test('All feeds shows every story until Unread only is picked, and the sync pill replaces the refresh button', async ({ page }) => {
  await open(page, 'light');
  const viewMenu = page.getByTestId('docked-bar').getByTestId('view-menu');
  const menu = page.getByRole('menu', { name: 'View' });
  await viewMenu.click();
  // The View menu's Show (docs/product.md, Feeds): every story by default, Unread only on request, remembered per view.
  await expect(menu.getByRole('menuitemradio', { name: 'Every story' })).toHaveAttribute('aria-checked', 'true');
  await expect(menu.getByRole('menuitemradio', { name: /^Unread only/ })).toHaveAttribute('aria-checked', 'false');
  await expect(pane(page).getByRole('button', { name: /^All feeds/ })).toHaveAttribute('aria-current', 'page');
  await page.keyboard.press('Escape');

  await expect(pane(page).getByTestId('sync-dot')).toHaveAttribute('aria-label', /^Up to date/);
  await expect(page.getByTestId('docked-bar').getByTestId('sync-dot')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Refresh', exact: true })).toHaveCount(0);

  await viewMenu.click();
  await menu.getByRole('menuitemradio', { name: 'Cards' }).click();
  await expect(viewMenu).toHaveAttribute('aria-label', 'View: Cards · Beside');
});

test('the rail opens search and settings, and the pane follows a site', async ({ page }) => {
  await open(page, 'light');
  await rail(page).getByRole('button', { name: /^Search/ }).click();
  await expect(page.getByRole('dialog').or(page.getByPlaceholder(/search/i)).first()).toBeVisible();
  await page.keyboard.press('Escape');

  // Settings is a section: its rail entry is a link, current while its pane and page show; a view's entry leaves it.
  await rail(page).getByRole('link', { name: 'Settings', exact: true }).click();
  await expect(page.getByRole('navigation', { name: 'Settings sections' })).toBeVisible();
  await expect(rail(page).getByRole('link', { name: 'Settings', exact: true })).toHaveAttribute('aria-current', 'page');
  await rail(page).getByRole('button', { name: 'Feeds', exact: true }).click();
  await expect(page.getByRole('navigation', { name: 'Settings sections' })).toHaveCount(0);

  await pane(page).getByRole('button', { name: 'Follow a site' }).click();
  await expect(page.getByRole('heading', { name: 'Add', exact: true })).toBeVisible();
});


test('? shows the keyboard shortcut sheet and Esc closes it; , opens Settings', async ({ page }) => {
  await open(page, 'light');
  await page.keyboard.press('?');
  const sheet = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole('heading', { name: 'Lists and stories' })).toBeVisible();
  await expect(sheet.getByText('Mark the feed, folder or list read')).toBeVisible();
  // Keys inside the sheet stay there: j does not open or move a story behind it.
  await page.keyboard.press('j');
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  // Closed, it leaves no [role="dialog"] behind: Today's page keys and the video page's keys stand down while one is there.
  await expect(page.locator('[role="dialog"]')).toHaveCount(0);
  await expect(page.getByTestId('docked-bar')).toHaveAttribute('data-story', 'false');

  await page.keyboard.press('?');
  await expect(sheet).toBeVisible();
  await sheet.getByRole('button', { name: 'Close' }).click();
  await expect(sheet).toBeHidden();

  await page.keyboard.press(',');
  await expect(page.getByRole('navigation', { name: 'Settings sections' })).toBeVisible();
  await expect(page).toHaveURL(/\/settings\/account$/);
});
