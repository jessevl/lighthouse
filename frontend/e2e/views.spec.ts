/**
 * Views: every list view has Layout (List, Cards) x Open stories (Beside, Full screen), remembered per view.
 * The View menu groups and its button label, persistence per view, Full screen opening the paged reader with Esc landing on the row, and Beside opening the pane.
 * Behaviour and attributes only, no screenshots. The screen is pinned to a desktop so narrowing the window keeps the desktop shell.
 */
import { expect, test, type Page } from '@playwright/test';
import { openList, setupApp, SETTINGS_VERSION } from './fixtures/mock-api';

test.use({ viewport: { width: 1440, height: 920 }, screen: { width: 1920, height: 1080 } });
test.setTimeout(90_000);

const STORY = 'City council approves waterfront plan';
const bar = (page: Page) => page.getByTestId('docked-bar');
const viewButton = (page: Page) => bar(page).getByTestId('view-menu');
const menu = (page: Page) => page.getByRole('menu', { name: 'View' });

async function open(page: Page, settings: Record<string, unknown> = {}) {
  await setupApp(page, { theme: 'light', readerToolbarHideDelay: 0, ...settings });
  await page.goto('/');
  await openList(page);
  // The first load compiles the dev bundle, so give it room.
  await expect(page.getByText(STORY).first()).toBeVisible({ timeout: 20_000 });
}

async function openMenu(page: Page) {
  await viewButton(page).click();
  await expect(menu(page)).toBeVisible();
}

test('the View menu has Layout and Open stories, and the button reads List · Beside', async ({ page }) => {
  await open(page);
  await expect(viewButton(page)).toHaveAttribute('aria-label', 'View: List · Beside');
  await openMenu(page);
  const m = menu(page);
  for (const label of ['Layout', 'Open stories']) await expect(m.getByText(label, { exact: true })).toBeVisible();
  // Lists are always a front page (Arrange is not a choice); Show offers Every story (the default) or Unread only (U).
  await expect(m.getByText('Arrange', { exact: true })).toHaveCount(0);
  await expect(m.getByText('Show', { exact: true })).toBeVisible();
  await expect(m.getByRole('menuitemradio', { name: 'Every story' })).toHaveAttribute('aria-checked', 'true');
  await expect(m.getByRole('menuitemradio', { name: /Unread only/ })).toHaveAttribute('aria-checked', 'false');
  await expect(m.getByRole('menuitemradio', { name: 'List', exact: true })).toHaveAttribute('aria-checked', 'true');
  await expect(m.getByRole('menuitemradio', { name: 'Cards', exact: true })).toHaveAttribute('aria-checked', 'false');
  await expect(m.getByRole('menuitemradio', { name: 'Beside the list' })).toHaveAttribute('aria-checked', 'true');
  await expect(m.getByRole('menuitemradio', { name: 'Full screen' })).toHaveAttribute('aria-checked', 'false');
  await expect(m.getByRole('menuitemradio', { name: 'Magazine' })).toHaveCount(0);
  await expect(m.getByRole('menuitem', { name: 'Make this the default for new views' })).toBeVisible();
  await expect(m.getByText('One line each, quick to scan')).toBeVisible();

  await m.getByRole('menuitemradio', { name: 'Cards', exact: true }).click();
  await expect(viewButton(page)).toHaveAttribute('aria-label', 'View: Cards · Beside');
  await expect(page.locator('article.lh-card-item[data-entry-id]').first()).toBeVisible();
});

test('the choice is remembered per view and is stored in the settings', async ({ page }) => {
  await open(page);
  await openMenu(page);
  await menu(page).getByRole('menuitemradio', { name: 'Cards', exact: true }).click();
  await openMenu(page);
  await menu(page).getByRole('menuitemradio', { name: 'Full screen' }).click();
  await expect(viewButton(page)).toHaveAttribute('aria-label', 'View: Cards · Full screen');

  // Another view still follows the defaults.
  await page.getByTestId('pane').getByRole('button', { name: /^Read later/ }).click();
  await expect(page.getByTestId('stage-title')).toHaveText('Read later');
  await expect(viewButton(page)).toHaveAttribute('aria-label', 'View: List · Beside');

  // Persisted for the next visit (the fixture re-seeds settings on every load, so read the blob instead of reloading).
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('lighthouse-settings') ?? '{}'));
  expect(stored.version).toBe(SETTINGS_VERSION);
  expect(stored.state.viewsByScope.home).toEqual({ layout: 'cards', open: 'full' });
  expect(stored.state.viewsByScope).not.toHaveProperty('readlater');
  await page.getByTestId('pane').getByRole('button', { name: /^Read later/ }).click();
  await expect(viewButton(page)).toHaveAttribute('aria-label', 'View: List · Beside');
});

test('Make this the default changes what new views open as', async ({ page }) => {
  await open(page);
  await openMenu(page);
  await menu(page).getByRole('menuitemradio', { name: 'Cards', exact: true }).click();
  await openMenu(page);
  await menu(page).getByRole('menuitem', { name: 'Make this the default for new views' }).click();
  await expect(page.getByTestId('toast')).toContainText('New views open as Cards · Beside');
  await page.getByTestId('pane').getByRole('button', { name: /^Read later/ }).click();
  await expect(viewButton(page)).toHaveAttribute('aria-label', 'View: Cards · Beside');
});

test('Full screen opens the paged reader and Esc returns to the row', async ({ page }) => {
  await open(page, { viewsByScope: { home: { layout: 'list', open: 'full' } } });
  await expect(viewButton(page)).toHaveAttribute('aria-label', 'View: List · Full screen');
  await page.getByText(STORY).first().click();
  await expect(page.getByTestId('reader-page')).toContainText(/Pages? 1(–2)? of \d+/);
  await expect(page.getByTestId('full-view').getByTestId('story-bar')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('full-view').getByTestId('story-bar')).toHaveCount(0);
  // The row (or the lead card that holds it) has the focus again.
  await expect.poll(() => page.evaluate(() => document.activeElement?.closest('[data-entry-id]')?.textContent ?? '')).toContain(STORY);
});

test('Beside opens the pane reader next to the list', async ({ page }) => {
  await open(page);
  await page.getByText(STORY).first().click();
  await expect(bar(page)).toHaveAttribute('data-story', 'true');
  await expect(page.getByTestId('reader-page')).toHaveCount(0);
  await expect(page.locator('.lh-story-title')).toHaveText(/City council approves waterfront plan/);
});

test('Cards in Full screen open the paged reader and Esc focuses the card', async ({ page }) => {
  // A plain list, so the story is a card of the grid rather than the lead.
  await open(page, { viewsByScope: { home: { layout: 'cards', open: 'full', arrange: 'plain' } } });
  await page.locator('article.lh-card-item[data-entry-id]').filter({ hasText: STORY }).first().click();
  await expect(page.getByTestId('reader-page')).toContainText(/Pages? 1(–2)? of \d+/);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('full-view').getByTestId('story-bar')).toHaveCount(0);
  await expect(page.locator('article.lh-card-item[data-entry-id]:focus')).toHaveCount(1);
});

test.describe('The front page (always on since 2026-11-12)', () => {
  const lead = (page: Page) => page.getByTestId('lead-block');
  const headers = (page: Page) => page.locator('.lh-timegroup');

  test('All feeds is a front page: one compact lead, then time groups, and J walks the lead first', async ({ page }) => {
    await open(page);
    await expect(lead(page)).toBeVisible();
    await expect(lead(page)).toHaveAttribute('data-compact', 'true');
    await expect(lead(page).locator('.lh-lc')).toHaveCount(1);
    await expect(lead(page).locator('.lh-mini')).toHaveCount(0);
    await expect(headers(page).first()).toBeVisible();
    // The lead is lifted out of the rows below it.
    const leadId = await lead(page).locator('.lh-lc').getAttribute('data-entry-id');
    await expect(page.locator(`article.lh-row[data-entry-id="${leadId}"]`)).toHaveCount(0);

    const mainTitle = (await lead(page).locator('.lh-lc .ttl').innerText()).trim();
    await page.keyboard.press('j');
    await expect(page.locator('.lh-story-title')).toHaveText(mainTitle);
    // Beside the open story the list is narrow and has no lead: the story sits in its time group.
    await expect(lead(page)).toHaveCount(0);
    await expect(page.locator(`article.lh-row[data-entry-id="${leadId}"]`)).toHaveAttribute('data-selected', 'true');
  });

  test('read stories stay in the list and step back: a lighter headline and a faded picture', async ({ page }) => {
    await open(page);
    // A read story with a picture, not the selected one (a selected or hovered story shows its picture whole).
    const read = page.locator('article.lh-row[data-read="true"][data-pic="true"]:not([data-selected="true"])').first();
    await expect(read).toBeVisible();
    await expect(read.locator('.lh-tt')).toHaveClass(/\brd\b/);
    await page.mouse.move(0, 0);
    await expect.poll(() => read.locator('img').first().evaluate((el) => Number(getComputedStyle(el).opacity))).toBeLessThan(1);
    await read.hover();
    await expect.poll(() => read.locator('img').first().evaluate((el) => Number(getComputedStyle(el).opacity))).toBe(1);
  });

  test('Cards lead and group too', async ({ page }) => {
    await open(page, { viewsByScope: { home: { layout: 'cards', open: 'beside' } } });
    await expect(lead(page)).toBeVisible();
    await expect(lead(page).locator('.lh-mini')).toHaveCount(3);
    await expect(page.locator('.lh-timegroup[data-cards="true"]').first()).toBeVisible();
    // The lead's cards take part in the picking like the rows.
    await lead(page).locator('.lh-lc .lh-stretch').click({ modifiers: ['Control'] });
    await expect(lead(page).locator('.lh-lc')).toHaveAttribute('data-picked', 'true');
  });
});
