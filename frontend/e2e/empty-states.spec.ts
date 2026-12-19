/**
 * Empty states: with the API serving zero entries, Today (the edition) says there is nothing to bind, All feeds shows "caught up" with the count of
 * stories read today, and Read later shows its own empty state (Starred is part of it now). Screenshots at both viewports in light, dark and e-ink.
 * The UI must never say "Bookmarks" or "No articles found".
 */
import { expect, test, type Page } from '@playwright/test';
import { FIXED_NOW } from './fixtures/data';
import { openList, setupApp } from './fixtures/mock-api';
import { forEachViewport } from './viewports';

const THEME_SETTINGS = {
  light: { theme: 'light' },
  dark: { theme: 'dark' },
  eink: { theme: 'light', einkMode: true },
} as const;

async function openEmpty(page: Page, theme: keyof typeof THEME_SETTINGS) {
  await setupApp(page, THEME_SETTINGS[theme], { empty: true });
  // 42 stories read today on this device (the counter is per day, so use the frozen clock's date).
  const date = new Date(FIXED_NOW).toISOString().slice(0, 10);
  await page.addInitScript(
    ([d]) => localStorage.setItem('lighthouse-read-today', JSON.stringify({ date: d, count: 42 })),
    [date],
  );
  await page.goto('/');
}

async function settle(page: Page) {
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
}

async function expectNoOldCopy(page: Page) {
  const text = await page.locator('body').innerText();
  expect(text).not.toContain('Bookmarks');
  expect(text).not.toContain('No articles found');
}

forEachViewport((vp) => {
  for (const theme of ['light', 'dark', 'eink'] as const) {
    test(`Today has nothing to bind, ${theme}, ${vp}`, async ({ page }) => {
      await openEmpty(page, theme);
      // The app starts on Today: with no unread stories the edition has nothing to bind.
      const card = page.getByTestId('edition-empty');
      await expect(card).toBeVisible();
      await expect(card.getByRole('heading', { name: "That's today" })).toBeVisible();
      await settle(page);
      await expectNoOldCopy(page);
    });

    // Shot: light on both viewports, dark on desktop; e-ink and phone dark add no layout of their own.
    const shootCaughtUp = theme === 'light' || (theme === 'dark' && vp === 'desktop');
    test(`All feeds is caught up, ${theme}, ${vp}`, { tag: shootCaughtUp ? '@visual' : undefined }, async ({ page }) => {
      await openEmpty(page, theme);
      await openList(page);
      const card = page.getByTestId('empty-caught-up');
      await expect(card).toBeVisible();
      await expect(card.getByRole('heading', { name: 'All caught up' })).toBeVisible();
      await expect(card).toContainText('42 stories today');
      await settle(page);
      await expectNoOldCopy(page);
      if (shootCaughtUp) await expect(page).toHaveScreenshot(`caught-up-${theme}-${vp}.png`);
    });

    // The shot keeps its old name (starred-*.png): Read later took Starred's place.
    test(`Read later is empty, ${theme}, ${vp}`, { tag: theme === 'light' ? '@visual' : undefined }, async ({ page }) => {
      await openEmpty(page, theme);
      await openList(page, 'Read later');
      const card = page.getByTestId('empty-read-later');
      await expect(card).toBeVisible();
      await expect(card.getByRole('heading', { name: 'Nothing kept for later' })).toBeVisible();
      await expect(card).toContainText('Keep a story with Read later');
      await expect(page.getByTestId('empty-starred')).toHaveCount(0);
      await settle(page);
      await expectNoOldCopy(page);
      if (theme === 'light') await expect(page).toHaveScreenshot(`starred-${theme}-${vp}.png`);
    });
  }
});
