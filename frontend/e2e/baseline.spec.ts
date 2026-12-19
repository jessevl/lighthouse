/**
 * Baseline screenshots of the CURRENT UI (home list, light theme) at the desktop and phone viewports.
 * A smoke test that the harness works: fixtures, auth seeding, frozen clock and network blocking.
 */
import { expect, test } from '@playwright/test';
import { openList, setupApp } from './fixtures/mock-api';
import { forEachViewport } from './viewports';

forEachViewport((vp) => {
  // The phone's Today is shot in today.spec and phone.spec, so only the desktop list is a screenshot here.
  test(`home list, light, ${vp}`, { tag: vp === 'desktop' ? '@visual' : undefined }, async ({ page }) => {
    await setupApp(page, { theme: 'light' });
    await page.goto('/');
    await openList(page);

    await expect(page.getByText('City council approves waterfront plan').first()).toBeVisible();
    // Wait for feed icons and article thumbnails so the shot is complete.
    await page.waitForLoadState('networkidle');
    await page.evaluate(() => document.fonts.ready);

    if (vp === 'desktop') await expect(page).toHaveScreenshot('home-list-light-desktop.png');
  });
});
