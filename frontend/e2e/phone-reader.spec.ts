/**
 * The phone reader at 390x844 with touch: the header pill, the capsule of story actions at
 * thumb height, the actions sheet (radius 36, the story header, rows), Previous and Next, Aa and Story details in sheets, and the Android back gesture closing the sheet
 * before the reader. Screenshots in light, dark and e-ink. Hacker News (Algolia) is answered from a fixture.
 */
import { expect, test, type Page } from '@playwright/test';
import { entries } from './fixtures/data';
import { mockHnThread, openList, setupApp } from './fixtures/mock-api';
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
const STORY_ID = '1000';
const HN_ITEM = 4242;
const HN_THREAD = {
  id: HN_ITEM,
  created_at: '2026-03-13T10:00:00.000Z',
  author: 'submitter',
  title: 'City council approves waterfront plan after long debate',
  url: 'https://example.com/waterfront',
  text: null,
  points: 340,
  parent_id: null,
  children: [
    { id: '1', created_at: '2026-03-13T11:00:00.000Z', author: 'roadtripper', text: '<p>The promenade, after twenty years of talk.</p>', points: null, parent_id: HN_ITEM, children: [] },
    { id: '2', created_at: '2026-03-13T11:30:00.000Z', author: 'second', text: '<p>A second comment.</p>', points: null, parent_id: HN_ITEM, children: [] },
  ],
};

/** Opens the first story, which carries a Hacker News discussion. */
async function openReader(page: Page, theme: keyof typeof THEMES = 'light') {
  await setupApp(page, THEMES[theme]);
  await page.route('**/v1/entries?*', (route) => {
    const url = new URL(route.request().url());
    const status = url.searchParams.get('status');
    const rows = entries
      .map((e) => (e.id === STORY_ID ? { ...e, comments_url: `https://news.ycombinator.com/item?id=${HN_ITEM}` } : e))
      .filter((e) => !status || e.status === status);
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ total: rows.length, entries: rows }) });
  });
  await mockHnThread(page, HN_THREAD);
  await page.goto('/');
  await openList(page);
  await expect(page.getByText(FIRST_STORY).first()).toBeVisible();
  await page.getByText(FIRST_STORY).first().tap();
  await expect(page.getByTestId('reader-capsule')).toBeVisible();
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(500);
}

const sheet = (page: Page) => page.getByRole('dialog', { name: 'Story actions' });
const more = (page: Page) => page.getByTestId('reader-capsule').getByRole('button', { name: 'More' });

for (const theme of ['light', 'dark', 'eink'] as const) {
  // Dark is not shot: light and e-ink are the two looks that differ.
  test(`the story with its top capsule, ${theme}`, { tag: theme !== 'dark' ? '@visual' : undefined }, async ({ page }) => {
    await openReader(page, theme);
    await expect(page.getByTestId('reader-capsule')).toBeVisible();
    if (theme !== 'dark') await expect(page).toHaveScreenshot(`phone-reader-${theme}.png`, { maxDiffPixels: 2500 });
  });
}

test('the tab bar is gone, the capsule floats across the top and html says the reader is open', async ({ page }) => {
  await openReader(page);
  await expect(page.getByTestId('phone-tabs')).toHaveCount(0);
  await expect(page.locator('html')).toHaveAttribute('data-phone-reader', 'open');
  const capsule = page.getByTestId('reader-capsule');
  const box = must(await capsule.boundingBox());
  expect(Math.round(box.y)).toBe(16);
  expect(Math.round(box.x + box.width / 2)).toBe(195);
  for (const name of ['Back', 'Previous story', 'Next story', 'Listen', 'Read later', 'Reading settings', 'More']) await expect(capsule.getByRole('button', { name })).toBeVisible();
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.getByTestId('phone-tabs')).toBeVisible();
  await expect(page.locator('html')).not.toHaveAttribute('data-phone-reader', 'open');
});

test('the text has 20 px side margins and nothing floats at the foot', async ({ page }) => {
  await openReader(page);
  const layout = must(await page.locator('[data-article-layout]').boundingBox());
  const pad = await page.locator('[data-article-layout]').evaluate((el) => Number.parseFloat(getComputedStyle(el).paddingLeft));
  expect(pad).toBe(20);
  expect(Math.round(layout.x)).toBe(0);
  const capsule = must(await page.getByTestId('reader-capsule').boundingBox());
  expect(capsule.y).toBeLessThan(80);
  const foot = page.getByTestId('phone-page-count');
  if (await foot.count()) {
    const stage = must(await page.locator('.pr-stage').boundingBox());
    expect(must(await foot.boundingBox()).y).toBeGreaterThanOrEqual(stage.y + stage.height - 1);
  }
});

test('More opens the actions sheet: the story header, then the rows', { tag: '@visual' }, async ({ page }) => {
  await openReader(page);
  await more(page).click();
  await expect(sheet(page)).toBeVisible();
  await expect(sheet(page)).toContainText('City council approves waterfront plan');
  // No quick tiles: the capsule already has those actions.
  await expect(sheet(page).locator('.lh-qts')).toHaveCount(0);
  await expect(sheet(page).locator('.lh-sheet-story')).toBeVisible();
  await expect(sheet(page).getByRole('button', { name: /^Mark as (un)?read$/ })).toBeVisible();
  await expect(sheet(page).getByRole('button', { name: 'Open original' })).toBeVisible();
  await expect(sheet(page).getByRole('button', { name: /^Discussion/ })).toBeVisible();
  await expect(sheet(page).getByRole('button', { name: /The Daily Ledger/ })).toContainText('Feed ›');
  await page.waitForTimeout(400);
  const panel = must(await page.locator('.lh-sheet').boundingBox());
  expect(panel.x).toBe(8);
  expect(panel.width).toBe(390 - 16);
  await expect(page).toHaveScreenshot('phone-actions-sheet-light.png', { maxDiffPixels: 2500 });
});

test('the sheet marks the story unread and its feed row opens that feed', async ({ page }) => {
  await openReader(page);
  await more(page).click();
  await sheet(page).getByRole('button', { name: 'Mark as unread' }).click();
  await expect(sheet(page)).toHaveCount(0);
  await more(page).click();
  await expect(sheet(page).getByRole('button', { name: 'Mark as read' })).toBeVisible();
  await sheet(page).getByRole('button', { name: /The Daily Ledger/ }).click();
  await expect(page.getByRole('heading', { name: 'The Daily Ledger', level: 1 })).toBeVisible();
  await expect(page.getByTestId('reader-capsule')).toHaveCount(0);
});

test('Read later in the capsule toggles, and there is no Star', async ({ page }) => {
  await openReader(page);
  const capsule = page.getByTestId('reader-capsule');
  await expect(capsule.getByRole('button', { name: /^(Star|Unstar)$/ })).toHaveCount(0);
  const later = capsule.getByRole('button', { name: 'Read later' });
  // The fixture story may already be kept (Read later is the server's starred flag).
  const before = await later.getAttribute('aria-pressed');
  await later.click();
  await expect(later).not.toHaveAttribute('aria-pressed', must(before));
  await later.click();
  await expect(later).toHaveAttribute('aria-pressed', must(before));
});

test('Aa opens the reading settings in a sheet, with no Scroll or Pages choice', async ({ page }) => {
  await openReader(page);
  await page.getByTestId('reader-capsule').getByRole('button', { name: 'Reading settings' }).click();
  const settings = page.getByRole('dialog', { name: 'Reading settings' });
  await expect(settings).toBeVisible();
  await expect(settings.getByTestId('reading-panel')).toBeVisible();
  await expect(settings.getByText('Typeface').first()).toBeVisible();
  // A story that scrolls has no Columns; the layout sets the flow.
  await expect(settings.getByTestId('columns-auto')).toHaveCount(0);
  await expect(page.getByTestId('mode-pages')).toHaveCount(0);
});

test('Story details in the sheet opens the story panel in a sheet', async ({ page }) => {
  await openReader(page);
  await more(page).click();
  await sheet(page).getByRole('button', { name: 'Story details' }).click();
  await expect(sheet(page)).toHaveCount(0);
  const details = page.getByRole('dialog', { name: 'Story', exact: true });
  await expect(details).toBeVisible();
  await expect(details.getByTestId('story-panel')).toBeVisible();
});

test('Previous and Next in the capsule move through the list', async ({ page }) => {
  await openReader(page);
  const header = page.getByTestId('reader-capsule');
  const previous = header.getByRole('button', { name: 'Previous story' });
  const next = header.getByRole('button', { name: 'Next story' });
  await expect(previous).toBeDisabled();
  await expect(next).toBeEnabled();
  await next.click();
  await expect(previous).toBeEnabled();
  await previous.click();
  await expect(previous).toBeDisabled();
});

test('Discussion in the sheet opens the discussion overlay', async ({ page }) => {
  await openReader(page);
  await more(page).click();
  await sheet(page).getByRole('button', { name: /^Discussion/ }).click();
  await expect(page.getByRole('button', { name: 'Back to article' })).toBeVisible();
});

test('Android back closes the sheet first, then the reader', async ({ page }) => {
  await openReader(page);
  await more(page).click();
  await expect(sheet(page)).toBeVisible();
  await page.goBack();
  await expect(sheet(page)).toHaveCount(0);
  await expect(page.getByTestId('reader-capsule')).toBeVisible();
  await page.goBack();
  await expect(page.getByTestId('reader-capsule')).toHaveCount(0);
  await expect(page.getByTestId('phone-tabs')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'All feeds', level: 1 })).toBeVisible();
});

test('the More sheet of the list closes with back too', async ({ page }) => {
  await setupApp(page, THEMES.light);
  await page.goto('/');
  await openList(page);
  await expect(page.getByText(FIRST_STORY).first()).toBeVisible();
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'View actions' })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('dialog', { name: 'View actions' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'All feeds', level: 1 })).toBeVisible();
});

test('opening a story paints the reader in place at once and nothing shifts', async ({ page }) => {
  await setupApp(page, THEMES.light);
  await page.goto('/');
  await openList(page);
  await expect(page.getByText(FIRST_STORY).first()).toBeVisible();
  await page.evaluate(() => {
    const w = window as unknown as { __shift: number };
    w.__shift = 0;
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) w.__shift += (e as unknown as { value: number }).value;
    }).observe({ type: 'layout-shift', buffered: false });
  });
  await page.getByText(FIRST_STORY).first().tap();
  const reader = page.locator('[data-reader="open"] .fixed.inset-0.z-40').first();
  await expect(reader).toBeVisible();
  // No slide-in: the reader sits at the top of the screen as it appears.
  expect((await reader.boundingBox())?.y).toBe(0);
  await page.waitForTimeout(800);
  expect(await page.evaluate(() => (window as unknown as { __shift: number }).__shift)).toBeLessThan(0.01);
});
