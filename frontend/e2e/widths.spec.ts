/**
 * Stage widths: the desktop shell lays out by the stage's own width (Wide, Medium, Narrow), the
 * side panel docks only when Wide, and the bar is never covered. Window widths, no phone user agent: 820 stays the desktop shell.
 * Geometry and attributes only, no screenshots.
 */
import { expect, test, type Page } from '@playwright/test';
import { openList, setupApp } from './fixtures/mock-api';
import { WIDTHS } from './viewports';
import { must } from './fixtures/must';

const STORY = 'City council approves waterfront plan';
const EXPECTED = { 1440: 'wide', 1180: 'medium', 1024: 'narrow', 820: 'narrow' } as const;

async function openStory(page: Page) {
  await setupApp(page, { theme: 'light' });
  await page.goto('/');
  await openList(page);
  await expect(page.getByText(STORY).first()).toBeVisible();
  await page.getByText(STORY).first().click();
  await expect(page.locator('.lh-story-title')).toHaveText(/City council approves waterfront plan/);
}

test('the five widths are exported', () => {
  expect([...WIDTHS]).toEqual([1440, 1180, 1024, 820, 390]);
});

// The screen stays a real desktop one: a narrow window on it is still a desktop, whatever touch points the test machine reports.
const at = (width: number) => ({ viewport: { width, height: 900 }, screen: { width: 1920, height: 1080 } });

for (const width of [1440, 1180, 1024, 820] as const) {
  test.describe(`${width}`, () => {
  test.use(at(width));
  test(`stage layout at ${width}`, async ({ page }) => {
    await openStory(page);
    const shell = page.getByTestId('desktop-shell');
    await expect(shell).toBeVisible();
    await expect(shell).toHaveAttribute('data-stage-layout', EXPECTED[width]);
    await expect(page.locator('.lh-stage')).toHaveAttribute('data-layout', EXPECTED[width]);

    await page.keyboard.press('t');
    const side = page.getByTestId('side-panel');
    await expect(side).toBeVisible();
    // The panel slides in (the lift): measure where it comes to rest.
    await side.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
    const stage = must(await page.locator('.lh-stage').boundingBox());
    const panel = must(await side.boundingBox());
    const bar = must(await page.getByTestId('docked-bar').boundingBox());

    if (EXPECTED[width] === 'wide') {
      await expect(side).not.toHaveAttribute('role', 'dialog');
      expect(Math.round(panel.x + panel.width)).toBe(Math.round(stage.x + stage.width - 1));
      expect(panel.width).toBeGreaterThanOrEqual(338);
    } else {
      await expect(side).toHaveAttribute('role', 'dialog');
      expect(panel.y).toBeGreaterThanOrEqual(bar.y + bar.height);
    }
    const apart = panel.x >= bar.x + bar.width - 1 || panel.y >= bar.y + bar.height - 1;
    expect(apart).toBe(true);

    if (EXPECTED[width] !== 'wide') {
      await page.keyboard.press('Escape');
      await expect(side).toHaveCount(0);
    }
  });
  });
}

test.describe('Narrow close', () => {
test.use(at(820));
test('Narrow: the story covers the list, and Close shows it again with the row focused', async ({ page }) => {
  await openStory(page);
  await expect(page.locator('.lh-stage-list')).toBeHidden();
  await expect(page.locator('.lh-stage-story')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.lh-stage-story')).toHaveCount(0);
  await expect(page.locator('.lh-stage-list')).toBeVisible();
  await expect(page.locator('[data-entry-id="1000"]:focus-within')).toHaveCount(1);
});
});
