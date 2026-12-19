/**
 * Add them straight after load lands on the new last section: a mount or resize reflow must not leave the chip on the Cover.
 * The screen is pinned to a desktop like widths.spec.ts.
 */
import { expect, test } from '@playwright/test';
import { setupApp } from './fixtures/mock-api';

test.use({ viewport: { width: 1440, height: 920 }, screen: { width: 1920, height: 1080 } });
test.setTimeout(120_000);

test('Add them pressed the moment the pill shows lands on Since this morning', async ({ page }) => {
  await setupApp(page, { theme: 'light', readerToolbarHideDelay: 0 }, { newSince: 3 });
  await page.goto('/');
  await expect(page.getByTestId('edition')).toBeVisible({ timeout: 20_000 });
  const pill = page.getByTestId('edition-pill');
  await expect(pill).toBeVisible();
  await pill.click();
  await expect(page.locator('[data-testid="edition-chip"][aria-current]')).toContainText('Since this morning');
  await expect(pill).toHaveCount(0);
});
