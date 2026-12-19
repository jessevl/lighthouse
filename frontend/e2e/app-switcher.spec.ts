/**
 * The rail's app switcher and the sync dot. With other suite apps listed (`GET /api/suite/apps`, from LIGHTHOUSE_SUITE_APPS) the rail shows the switcher and its menu lists the current app and the others; with none an app installed by hand has no switcher. The sync dot sits in the pane's heading while the pane docks.
 */
import { expect, test } from '@playwright/test';
import { openList, setupApp } from './fixtures/mock-api';
import { DESKTOP } from './viewports';

test.use(DESKTOP);

test('with other suite apps listed, the rail has the switcher and its menu lists them', async ({ page }) => {
  await setupApp(page, { theme: 'light' }, { suiteApps: [{ id: 'drift', name: 'Drift', url: 'https://drift.test' }] });
  await page.goto('/');
  await openList(page);
  await page.getByTestId('app-switcher').click();
  const menu = page.getByRole('menu', { name: 'Suite apps' });
  await expect(menu.getByRole('menuitem', { name: /Drift/ })).toHaveAttribute('href', 'https://drift.test');
  await expect(page.locator('.fr-switch-name').first()).toContainText('Lighthouse');
});

test('with none listed there is no switcher', async ({ page }) => {
  await setupApp(page, { theme: 'light' }, { suiteApps: [] });
  await page.goto('/');
  await openList(page);
  await expect(page.getByTestId('rail')).toBeVisible();
  await expect(page.getByTestId('app-switcher')).toHaveCount(0);
});

test('the sync dot follows the pane heading while the pane docks', async ({ page }) => {
  await setupApp(page, { theme: 'light' });
  await page.goto('/');
  await openList(page);
  await expect(page.getByTestId('pane-head').getByTestId('sync-dot')).toBeVisible();
  await expect(page.getByTestId('docked-bar').getByTestId('sync-dot')).toHaveCount(0);
});
