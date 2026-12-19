/**
 * Resizing the window from 1440 to 820 px with the Cards layout and Full screen stories: no crash, the cards stay, and the docked View menu keeps its name.
 * Playwright's setViewportSize resets `screen` to the viewport, so the desktop case pins
 * the screen to 1920x1080 with an init script; the other case lets a touch-capable machine flip to the tablet shell on the way (hook order in MenusHost).
 */
import { expect, test, type Page } from '@playwright/test';
import { openList, setupApp } from './fixtures/mock-api';

test.use({ viewport: { width: 1440, height: 920 }, screen: { width: 1920, height: 1080 } });
test.setTimeout(90_000);

const STORY = 'City council approves waterfront plan';

async function openCards(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setupApp(page, { theme: 'light', viewsByScope: { home: { layout: 'cards', open: 'full' } } });
  await page.goto('/');
  await openList(page);
  await expect(page.locator('article.lh-card-item[data-entry-id]').first()).toBeVisible();
  await expect(page.getByText(STORY).first()).toBeVisible();
  return errors;
}

test('a desktop window narrowed to 820 px keeps the cards and the View menu', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window.screen, 'width', { get: () => 1920 });
    Object.defineProperty(window.screen, 'height', { get: () => 1080 });
  });
  const errors = await openCards(page);
  await expect(page.getByRole('button', { name: /^View/ })).toBeVisible();

  await page.setViewportSize({ width: 820, height: 900 });
  await expect(page.locator('article.lh-card-item[data-entry-id]').first()).toBeVisible();
  await expect(page.getByRole('button', { name: /^View/ })).toBeVisible();
  expect(errors).toEqual([]);
});

test('the shell switching to the tablet layout on the way down does not crash', async ({ page }) => {
  const errors = await openCards(page);
  await page.setViewportSize({ width: 820, height: 900 });
  await expect(page.getByText('Something went wrong!')).toHaveCount(0);
  expect(errors).toEqual([]);
});
