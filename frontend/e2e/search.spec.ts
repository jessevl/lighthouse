/**
 * The search palette.
 * Opening (Ctrl/Cmd+K and /), highlighted matches, the keyboard model (arrows, Tab for scope, Enter, Esc), Books scope,
 * Mark all read with Undo, the quoted FTS query that reaches the API, the stale-response race, and screenshots in light, dark and e-ink at desktop plus one at phone.
 */
import { expect, test, type Page, type Route } from '@playwright/test';
import { openList, setupApp } from './fixtures/mock-api';
import { DESKTOP, PHONE } from './viewports';

test.use(DESKTOP);

const THEMES = {
  light: { theme: 'light' },
  dark: { theme: 'dark' },
  eink: { theme: 'light', einkMode: true },
} as const;

const palette = (page: Page) => page.getByRole('dialog', { name: 'Search' });
const resultRows = (page: Page) => palette(page).locator('button.sp-r[data-row="entry"]');
const scope = (page: Page, name: string) => palette(page).locator('.sp-sc', { hasText: name });

async function open(page: Page, theme: keyof typeof THEMES = 'light') {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await setupApp(page, THEMES[theme]);
  await page.goto('/');
  await openList(page);
  await expect(page.locator('article.lh-row[data-entry-id]').first()).toBeVisible();
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
}

async function openPalette(page: Page) {
  await page.keyboard.press('ControlOrMeta+k');
  await expect(palette(page)).toBeVisible();
  await expect(palette(page).getByRole('textbox', { name: 'Search' })).toBeFocused();
}

async function settled(page: Page) {
  await page.waitForFunction(() => Array.from(document.images).every((img) => img.complete));
  await page.evaluate(() => document.fonts.ready);
}

test.describe('keyboard flow', () => {
  test('Ctrl/Cmd+K and / open it; typing shows marked results; Esc closes', async ({ page }) => {
    await open(page);
    await openPalette(page);
    await page.keyboard.press('Escape');
    await expect(palette(page)).toHaveCount(0);

    await page.keyboard.press('/');
    await expect(palette(page)).toBeVisible();
    await page.keyboard.type('quiet');
    await expect(resultRows(page)).toHaveCount(3);
    await expect(resultRows(page).first().locator('mark')).toHaveText('quiet', { ignoreCase: true });
    // Stories, Episodes, Videos and Books (the mock answers every kind with the same stories).
    await expect(palette(page).locator('.sp-count')).toHaveText('12 results');
    await expect(scope(page, 'Stories')).toContainText('3');
    await expect(scope(page, 'Episodes')).toContainText('3');
    await expect(scope(page, 'Videos')).toContainText('3');
    await expect(scope(page, 'Books')).toContainText('3');
    await page.keyboard.press('Escape');
    await expect(palette(page)).toHaveCount(0);
  });

  test('arrows move the selection and the preview follows', async ({ page }) => {
    await open(page);
    await openPalette(page);
    await page.keyboard.type('quiet');
    await expect(resultRows(page)).toHaveCount(3);
    const title = palette(page).locator('.sp-ptitle');
    await expect(resultRows(page).nth(0)).toHaveClass(/on/);
    const first = await title.innerText();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expect(resultRows(page).nth(2)).toHaveClass(/on/);
    await expect(title).not.toHaveText(first);
    await expect(title).toHaveText(/part 3/);
    await expect(palette(page).locator('.sp-pbody mark').first()).toBeVisible();
    await page.keyboard.press('ArrowUp');
    await expect(resultRows(page).nth(1)).toHaveClass(/on/);
  });

  test('Tab changes scope to Books; Enter on a story opens it', async ({ page }) => {
    await open(page);
    await openPalette(page);
    await page.keyboard.type('quiet');
    await expect(resultRows(page)).toHaveCount(3);
    await page.keyboard.press('Tab');
    await expect(scope(page, 'Stories')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Tab');
    await expect(scope(page, 'Feeds')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Tab');
    await expect(scope(page, 'Episodes')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Tab');
    await expect(scope(page, 'Videos')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Tab');
    await expect(scope(page, 'Books')).toHaveAttribute('aria-pressed', 'true');
    await expect(palette(page).locator('button.sp-r[data-row="book"]', { hasText: 'Quiet Machines' })).toBeVisible();
    for (let i = 0; i < 5; i++) await page.keyboard.press('Shift+Tab');
    await expect(scope(page, 'Everything')).toHaveAttribute('aria-pressed', 'true');

    await page.keyboard.press('Enter');
    await expect(palette(page)).toHaveCount(0);
    await expect(page.locator('.lh-story-title')).toHaveText('Why the quiet middle of the internet is the best part');
  });

  test('Ctrl/Cmd+Enter opens the original in a new tab', async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      (window as unknown as { opened: string[] }).opened = [];
      window.open = (url) => {
        (window as unknown as { opened: string[] }).opened.push(String(url));
        return null;
      };
    });
    await openPalette(page);
    await page.keyboard.type('quiet');
    await expect(resultRows(page)).toHaveCount(3);
    await page.keyboard.press('ControlOrMeta+Enter');
    await expect.poll(() => page.evaluate(() => (window as unknown as { opened: string[] }).opened)).toEqual([expect.stringContaining('post-1001')]);
    await expect(palette(page)).toBeVisible();
  });
});

test.describe('actions', () => {
  test('Mark all N results read offers Undo', async ({ page }) => {
    await open(page);
    await openPalette(page);
    await page.keyboard.type('ferry');
    await expect(resultRows(page)).toHaveCount(3);
    const action = palette(page).getByRole('button', { name: /Mark all 3 results read/ });
    await expect(action).toContainText('Undo for 8 seconds');
    await action.click();
    await expect(palette(page)).toHaveCount(0);
    const toast = page.getByTestId('toast');
    await expect(toast).toContainText('Marked 2 stories read');
    await expect(toast.getByRole('button', { name: 'Undo' })).toBeVisible();
  });

  test('Shift+Enter marks the results read', async ({ page }) => {
    await open(page);
    await openPalette(page);
    await page.keyboard.type('ferry');
    await expect(resultRows(page)).toHaveCount(3);
    await page.keyboard.press('Shift+Enter');
    await expect(page.getByTestId('toast')).toContainText('Marked 2 stories read');
  });

  test('The Unread chip asks the server for unread stories', async ({ page }) => {
    await open(page);
    await openPalette(page);
    const asked = page.waitForRequest((r) => /\/v1\/entries\?/.test(r.url()) && new URL(r.url()).searchParams.get('status') === 'unread');
    await palette(page).getByRole('textbox', { name: 'Search' }).fill('ferry');
    await palette(page).getByRole('button', { name: 'Unread', exact: true }).click();
    await asked;
    await expect(resultRows(page)).toHaveCount(2);
  });

  test('a web address offers Follow and subscribes', async ({ page }) => {
    await open(page);
    await openPalette(page);
    await page.keyboard.type('example.org');
    await expect(palette(page).getByRole('button', { name: /Follow example\.org/ })).toBeVisible();
    const found = palette(page).locator('button.sp-r[data-row="found"]');
    await expect(found).toContainText('example.org feed');
    await expect(found.locator('.sp-follow')).toHaveText('Follow');
    const created = page.waitForRequest((r) => r.method() === 'POST' && /\/v1\/feeds$/.test(r.url()));
    await found.click();
    const body = (await created).postDataJSON();
    expect(body.feed_url).toBe('https://example.org/feed.xml');
    await expect(page.getByTestId('toast')).toContainText('Following example.org feed');
  });
});

test.describe('what is sent', () => {
  test('a hyphenated query goes out as a quoted FTS query', async ({ page }) => {
    await open(page);
    await openPalette(page);
    const searches: string[] = [];
    page.on('request', (r) => {
      if (r.url().includes("/v1/entries?")) searches.push(new URL(r.url()).searchParams.get('search') ?? '');
    });
    await page.keyboard.type('solid-state battery');
    await expect.poll(() => searches[searches.length - 1]).toBe('"solid-state" "battery"*');
    expect(searches.every((q) => q === '' || q.startsWith('"'))).toBe(true);
    await expect(palette(page).getByTestId('empty-search')).toBeVisible();
  });

  test('a slow answer to an older query never replaces the newer one', async ({ page }) => {
    await open(page);
    const slow = async (route: Route) => {
      const search = new URL(route.request().url()).searchParams.get('search') ?? '';
      if (search !== '"fer"*') return route.fallback();
      // The answer to "fer" (every story starting so), delivered long after the answer to "ferry".
      await new Promise((resolve) => setTimeout(resolve, 1500));
      try {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ total: 0, entries: [] }) });
      } catch {
        // The page aborted the request, which is the point.
      }
    };
    await page.route('**/v1/entries?*', slow);
    await openPalette(page);
    await page.keyboard.type('fer');
    await page.waitForTimeout(350);
    await page.keyboard.type('ry');
    await expect(resultRows(page)).toHaveCount(3);
    await page.waitForTimeout(1800);
    await expect(resultRows(page)).toHaveCount(3);
    await expect(resultRows(page).first()).toContainText('Ferry');
  });

  test('the footer states the real window from the server settings', async ({ page }) => {
    await open(page);
    await page.route('**/v1/settings', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ retention: { max_age_days: 90 } }) }));
    await openPalette(page);
    await expect(palette(page).getByTestId('search-window')).toHaveText('Searching the last 90 days kept on your server');
  });

  test('the footer falls back when the server does not say', async ({ page }) => {
    await open(page);
    await openPalette(page);
    await expect(palette(page).getByTestId('search-window')).toHaveText('Searching what your server keeps');
  });
});

test.describe('screenshots', () => {
  for (const theme of ['light', 'dark', 'eink'] as const) {
    // E-ink is not shot: the palette has no e-ink layout of its own.
    test(`palette with results, ${theme}`, { tag: theme !== 'eink' ? '@visual' : undefined }, async ({ page }) => {
      await open(page, theme);
      await openPalette(page);
      await page.keyboard.type('quiet');
      await expect(resultRows(page)).toHaveCount(3);
      await settled(page);
      await page.mouse.move(0, 0);
      if (theme !== 'eink') await expect(palette(page)).toHaveScreenshot(`search-${theme}.png`);
    });
  }
});

test.describe('phone', () => {
  test.use(PHONE);

  test('a full sheet without the preview', { tag: '@visual' }, async ({ page }) => {
    await open(page);
    await openPalette(page);
    await page.keyboard.type('quiet');
    await expect(resultRows(page)).toHaveCount(3);
    await expect(palette(page).locator('.sp-prev')).toBeHidden();
    await settled(page);
    await expect(page).toHaveScreenshot('search-phone-light.png');
    await resultRows(page).first().tap();
    await expect(palette(page)).toHaveCount(0);
  });
});

test.describe('filters', () => {
  test('a typed token and its chip are the same filter', async ({ page }) => {
    await open(page);
    await openPalette(page);
    const input = palette(page).getByRole('textbox', { name: 'Search' });
    await input.fill('is:unread ferry');
    await expect(palette(page).getByRole('button', { name: 'Unread', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await palette(page).getByRole('button', { name: 'Unread', exact: true }).click();
    await expect(input).toHaveValue('ferry');
  });
});

