/**
 * Settings as a section of the shell: the rail's Settings entry, the `,` key and the
 * account initial go to `/settings/<section>`; the pane lists the pages (in three groups, with a search that lists the
 * matching settings) and the stage shows the one chosen under the docked bar (its crumb "Appearance", the pane's heading
 * row beside it saying Settings), built from Frameer's settings kit, with no Save buttons and themes as preview cards.
 * Each page has its own URL, so back, forward and a reload work; picking a view from the rail leaves Settings. On a
 * phone `/settings` is the list of pages and a page has Back to the list.
 * Screenshots of Appearance at desktop in light, dark and e-ink (where E-ink's own options show), and at phone (the
 * section list, then Appearance).
 */
import { expect, test, type Page } from '@playwright/test';
import { openList, setupApp } from './fixtures/mock-api';
import { DESKTOP, PHONE } from './viewports';

const THEME_SETTINGS = {
  light: { theme: 'light' },
  dark: { theme: 'dark' },
  eink: { theme: 'light', einkMode: true },
} as const;

// The signed-in person of the fixtures is the owner, so People shows too.
const SECTIONS = [
  { name: 'Account', slug: 'account' },
  { name: 'Appearance', slug: 'appearance' },
  { name: 'Reading', slug: 'reading' },
  { name: 'Speech', slug: 'speech' },
  { name: 'Feeds', slug: 'feeds' },
  { name: 'Listen and Watch', slug: 'listen-watch' },
  { name: 'Books', slug: 'books' },
  { name: 'Storage', slug: 'storage' },
  { name: 'Server', slug: 'server' },
  { name: 'People', slug: 'people' },
  { name: 'Compass', slug: 'compass' },
] as const;

const rail = (page: Page) => page.getByTestId('rail');
const sectionsNav = (page: Page) => page.getByRole('navigation', { name: 'Settings sections' });
const stage = (page: Page) => page.getByTestId('settings-page');

async function settle(page: Page) {
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
}

async function openSettings(page: Page) {
  // Desktop has a Settings entry on the rail; on a phone it sits in the sheet the header's More button opens.
  if (await page.getByTestId('phone-tabs').isVisible()) {
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('dialog', { name: 'View actions' }).getByRole('button', { name: 'Settings' }).click();
    await expect(page).toHaveURL(/\/settings$/);
  } else {
    await rail(page).getByRole('link', { name: 'Settings', exact: true }).click();
    // The desktop has no list screen of its own (the pane is the list): /settings goes on to the first page.
    await expect(page).toHaveURL(/\/settings\/account$/);
  }
}

async function open(page: Page, theme: keyof typeof THEME_SETTINGS) {
  await setupApp(page, THEME_SETTINGS[theme]);
  await page.goto('/');
  await openList(page);
  await expect(page.getByText('City council approves waterfront plan').first()).toBeVisible();
  await openSettings(page);
}

/** Desktop: Settings open on Appearance. */
async function openAppearance(page: Page, theme: keyof typeof THEME_SETTINGS) {
  await open(page, theme);
  await sectionsNav(page).getByRole('link', { name: 'Appearance', exact: true }).click();
  await expect(stage(page).getByRole('heading', { name: 'Appearance', level: 1 })).toBeVisible();
}

test.describe('desktop', () => {
  test.use(DESKTOP);

  for (const theme of ['light', 'dark', 'eink'] as const) {
    // E-ink is not shot: the page is the same layout.
    test(`Appearance, ${theme}`, { tag: theme !== 'eink' ? '@visual' : undefined }, async ({ page }) => {
      await openAppearance(page, theme);
      await expect(rail(page).getByRole('link', { name: 'Settings', exact: true })).toHaveAttribute('aria-current', 'page');
      await expect(sectionsNav(page).getByRole('link', { name: 'Appearance' })).toHaveAttribute('aria-current', 'page');
      await expect(page.getByTestId('settings-bar').getByRole('navigation', { name: 'Breadcrumb' })).toHaveText('Appearance');
      await expect(sectionsNav(page).getByTestId('pane-head').getByRole('heading', { name: 'Settings', level: 2 })).toBeVisible();
      await expect(stage(page).getByRole('heading', { name: 'Appearance', level: 1 })).toBeVisible();
      await expect(stage(page).getByRole('button', { name: 'E-ink' })).toHaveAttribute('aria-pressed', String(theme === 'eink'));
      if (theme === 'eink') {
        await expect(stage(page).getByRole('radiogroup', { name: 'Hide controls after' })).toBeVisible();
      } else {
        await expect(stage(page).getByRole('radiogroup', { name: 'Hide controls after' })).toHaveCount(0);
      }
      // A page, not a dialog: no backdrop, no close button.
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await settle(page);
      if (theme !== 'eink') await expect(page).toHaveScreenshot(`page-appearance-${theme}-desktop.png`, { mask: [page.locator('.lh-st-about')] });
    });
  }

  test('every page has its own URL and its statistics load, with no Save button', async ({ page }) => {
    await open(page, 'light');
    for (const section of SECTIONS) {
      await sectionsNav(page).getByRole('link', { name: section.name, exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`/settings/${section.slug}$`));
      await expect(stage(page).getByRole('heading', { name: section.name, level: 1 })).toBeVisible();
      await expect(sectionsNav(page).getByRole('link', { name: section.name, exact: true })).toHaveAttribute('aria-current', 'page');
      await expect(stage(page).getByRole('button', { name: /^Save/ })).toHaveCount(0);
    }
    // The pages' numbers: the library's and Compass's AI use (24 hours, then 7 days).
    await sectionsNav(page).getByRole('link', { name: 'Feeds', exact: true }).click();
    await expect(stage(page).getByRole('list', { name: 'Your feeds in numbers' })).toBeVisible();
    await sectionsNav(page).getByRole('link', { name: 'Compass', exact: true }).click();
    const usage = stage(page).getByTestId('compass-usage');
    await expect(usage.getByTestId('usage-requests')).toContainText('42');
    await expect(usage.getByTestId('usage-functions')).toContainText('Summaries');
    await usage.getByRole('radio', { name: '7 days' }).click();
    await expect(usage.getByTestId('usage-requests')).toContainText('268');
  });

  test('back, forward and a reload keep the section; the rail leaves Settings for a view', async ({ page }) => {
    await open(page, 'light');
    await sectionsNav(page).getByRole('link', { name: 'Reading', exact: true }).click();
    await expect(page).toHaveURL(/\/settings\/reading$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/settings\/account$/);
    await expect(stage(page).getByRole('heading', { name: 'Account', level: 1 })).toBeVisible();
    await page.goForward();
    await expect(stage(page).getByRole('heading', { name: 'Reading', level: 1 })).toBeVisible();
    await page.reload();
    await expect(stage(page).getByRole('heading', { name: 'Reading', level: 1 })).toBeVisible();
    await expect(sectionsNav(page).getByRole('link', { name: 'Reading', exact: true })).toHaveAttribute('aria-current', 'page');

    await rail(page).getByRole('button', { name: 'Feeds', exact: true }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(stage(page)).toHaveCount(0);
    await expect(page.getByTestId('docked-bar')).toBeVisible();
    await expect(rail(page).getByRole('link', { name: 'Settings', exact: true })).not.toHaveAttribute('aria-current', 'page');
  });

  test('a link to a page opens it; /settings and an unknown page land on Account', async ({ page }) => {
    await setupApp(page, THEME_SETTINGS.light);
    await page.goto('/settings/books');
    await expect(stage(page).getByRole('heading', { name: 'Books', level: 1 })).toBeVisible();
    await page.goto('/settings');
    await expect(page).toHaveURL(/\/settings\/account$/);
    await page.goto('/settings/nowhere');
    await expect(page).toHaveURL(/\/settings\/account$/);
  });

  test(', and the account initial open Settings; the pane’s search finds a setting', async ({ page }) => {
    await setupApp(page, THEME_SETTINGS.light);
    await page.goto('/');
    await openList(page);
    await page.keyboard.press(',');
    await expect(page).toHaveURL(/\/settings\/account$/);
    await sectionsNav(page).getByRole('link', { name: 'Reading', exact: true }).click();
    // The account initial opens its menu; Your account opens Settings › Account.
    await rail(page).getByRole('button', { name: /^Account/ }).click();
    await page.getByRole('dialog', { name: 'Account' }).getByRole('button', { name: 'Your account' }).click();
    await expect(page).toHaveURL(/\/settings\/account$/);

    const search = sectionsNav(page).getByRole('searchbox', { name: 'Search settings' });
    await search.fill('opml');
    await expect(sectionsNav(page).getByRole('link')).toHaveText(['Your feeds as OPML · Feeds']);
    await sectionsNav(page).getByRole('link', { name: /Your feeds as OPML/ }).click();
    await expect(page).toHaveURL(/\/settings\/feeds$/);
    await expect(stage(page).getByRole('heading', { name: 'Feeds', level: 1 })).toBeVisible();
    await search.fill('zebra');
    await expect(sectionsNav(page).getByText('No settings match “zebra”.')).toBeVisible();
  });

  test('choosing Dark applies to the page at once', async ({ page }) => {
    await openAppearance(page, 'light');
    const html = page.locator('html');
    await expect(html).not.toHaveClass(/\bdark\b/);
    await stage(page).getByRole('button', { name: 'Dark' }).click();
    await expect(html).toHaveClass(/\bdark\b/);
    await expect(stage(page).getByRole('button', { name: 'Dark' })).toHaveAttribute('aria-pressed', 'true');
    await stage(page).getByRole('button', { name: 'Light' }).click();
    await expect(html).not.toHaveClass(/\bdark\b/);
  });

  test('E-ink options appear only while E-ink is on, and Never stops the auto-hide', async ({ page }) => {
    await openAppearance(page, 'light');
    await expect(stage(page).getByRole('radiogroup', { name: 'Hide controls after' })).toHaveCount(0);
    await stage(page).getByRole('button', { name: 'E-ink' }).click();
    // Settings stays on screen while the theme changes under it.
    await expect(page).toHaveURL(/\/settings\/appearance$/);
    const hide = stage(page).getByRole('radiogroup', { name: 'Hide controls after' });
    await expect(hide).toBeVisible();
    await hide.getByRole('radio', { name: 'Never' }).click();
    await expect(hide.getByRole('radio', { name: 'Never' })).toHaveAttribute('aria-checked', 'true');
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('lighthouse-settings') ?? '{}').state.readerToolbarHideDelay);
    expect(stored).toBe(0);
  });

  test('server settings save themselves, with a quiet Saved in the bar', async ({ page }) => {
    await open(page, 'light');
    await sectionsNav(page).getByRole('link', { name: 'Storage', exact: true }).click();
    const put = page.waitForRequest((r) => r.method() === 'PUT' && r.url().endsWith('/v1/settings'));
    await stage(page).getByRole('switch', { name: 'Keep Read later stories' }).click();
    expect((await put).postDataJSON()).toEqual({ 'retention.keep_starred': false });
    await expect(page.getByTestId('settings-bar').getByText('Saved', { exact: true })).toBeVisible();
  });
});

test.describe('phone', () => {
  test.use(PHONE);

  test('the page list first, then Appearance, and Back to the list', { tag: '@visual' }, async ({ page }) => {
    await open(page, 'light');
    const list = page.getByTestId('settings-list');
    await expect(list.getByRole('link', { name: 'Appearance' })).toBeVisible();
    await expect(page.getByTestId('large-title').getByRole('heading', { name: 'Settings' })).toBeVisible();
    // Settings is no tab: none is current.
    await expect(page.getByTestId('phone-tabs').locator('[aria-current="page"]')).toHaveCount(0);
    await settle(page);
    await expect(page).toHaveScreenshot('page-list-light-phone.png', { mask: [page.locator('.lh-st-about')] });

    await list.getByRole('link', { name: 'Appearance' }).click();
    await expect(page).toHaveURL(/\/settings\/appearance$/);
    await expect(page.getByTestId('large-title').getByRole('heading', { name: 'Appearance' })).toBeVisible();
    await expect(page.getByTestId('settings-page').getByRole('region', { name: 'Theme' })).toBeVisible();
    await settle(page);
    await expect(page).toHaveScreenshot('page-appearance-light-phone.png', { mask: [page.locator('.lh-st-about')] });

    await page.getByRole('button', { name: 'Back to Settings' }).click();
    await expect(page).toHaveURL(/\/settings$/);
    await expect(list.getByRole('link', { name: 'Reading' })).toBeVisible();

    // A tab leaves Settings.
    await page.getByTestId('phone-tabs').getByRole('button', { name: 'Today' }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(list).toHaveCount(0);
  });

  test('a page opened by its link goes Back to the list in its place', async ({ page }) => {
    await setupApp(page, THEME_SETTINGS.light);
    await page.goto('/settings/reading');
    await expect(page.getByTestId('large-title').getByRole('heading', { name: 'Reading' })).toBeVisible();
    await page.getByRole('button', { name: 'Back to Settings' }).click();
    await expect(page).toHaveURL(/\/settings$/);
    await expect(page.getByTestId('settings-list')).toBeVisible();
  });
});
