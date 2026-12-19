/**
 * Books parity: Unfinished is the default library filter, the cover opens the reader and the ⓘ corner opens the details panel
 * (with Edit, Mark finished and Delete), and the phone Books tab has Search plus the offline-only, Highlights and Authors filters.
 * No screenshots.
 */
import { expect, test, type Page } from '@playwright/test';
import { setupApp } from './fixtures/mock-api';
import { DESKTOP, PHONE } from './viewports';

async function openBooks(page: Page) {
  await setupApp(page, { theme: 'light' });
  await page.goto('/');
  const phone = (page.viewportSize()?.width ?? 1000) < 700;
  if (phone) await page.getByRole('button', { name: 'Books', exact: true }).click();
  else await page.getByTestId('rail').getByRole('button', { name: 'Books', exact: true }).click();
  await expect(page.getByTestId('books-view')).toBeVisible();
  await expect(page.getByTestId('continue-card')).toBeVisible();
}

test.describe('desktop', () => {
  test.use(DESKTOP);

  test('Unfinished is the default status and the first row', async ({ page }) => {
    await openBooks(page);
    const pane = page.getByTestId('pane');
    await expect(pane.getByRole('button', { name: /^Unfinished/ })).toBeVisible();
    // The first status row is Unfinished, before Not started.
    const labels = await pane.getByRole('button').allInnerTexts();
    expect(labels.findIndex((t) => /^Unfinished/.test(t))).toBeLessThan(labels.findIndex((t) => /^Not started/.test(t)));
  });

  test('the cover opens the reader; the info corner opens the panel with Edit, Mark finished and Delete', async ({ page }) => {
    await openBooks(page);
    await page.getByTestId('pane').getByRole('button', { name: /^Library/ }).first().click();
    const grid = page.getByTestId('books-library');
    await expect(grid).toBeVisible();

    await grid.getByRole('button', { name: 'Book details' }).first().click({ force: true });
    const panel = page.getByTestId('book-panel');
    await expect(panel).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Edit' })).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Delete' })).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Mark finished' })).toBeVisible();
    await panel.getByRole('button', { name: 'Close' }).click();

    await grid.getByRole('button', { name: 'Tidewater' }).first().click();
    await expect(page.getByTestId('book-panel')).toHaveCount(0);
    await expect(page.getByRole('toolbar', { name: 'Book controls' })).toBeVisible({ timeout: 20_000 });
  });
});

test.describe('phone', () => {
  test.use(PHONE);

  test('Books has Search, and the Library bar carries Offline only, Highlights and Authors', async ({ page }) => {
    await openBooks(page);
    await expect(page.getByRole('button', { name: 'Search', exact: true })).toBeVisible();
    await page.getByRole('group', { name: 'Books views' }).getByRole('button', { name: 'Library' }).click();
    const filters = page.getByRole('group', { name: 'More filters' });
    await expect(filters.getByRole('button', { name: 'Offline only' })).toBeVisible();
    await expect(filters.getByRole('button', { name: 'Highlights' })).toBeVisible();
    // Authors and Sort are pills that open the app's menu.
    await filters.getByRole('button', { name: 'Authors' }).click();
    await expect(page.getByRole('menu', { name: 'Authors' }).getByRole('menuitemradio', { name: 'All authors' })).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('Escape');
    await expect(filters.getByRole('button', { name: /^Sort: / })).toBeVisible();
    await expect(page.getByRole('group', { name: 'Show' }).getByRole('button', { name: 'Unfinished' })).toBeVisible();
  });

  test('Highlights is one compact bar: search, Filter (a sheet with kind, colour and order) and a menu with Export', async ({ page }) => {
    await openBooks(page);
    // The mock keeps highlights per page: make one, then reload into the Books view and open the pill that counts them.
    await page.evaluate(() =>
      fetch('/v1/books/1/highlights', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ cfi_range: 'epubcfi(/6/4!/4/2,/1:0,/1:5)', text: 'a kept line', color: 'yellow', chapter: 'One' }) }),
    );
    await page.reload();
    await page.getByRole('button', { name: 'Books', exact: true }).click();
    await expect(page.getByTestId('continue-card')).toBeVisible();
    await page.getByTestId('books-stats').getByRole('button', { name: /highlight/ }).click();
    const bar = page.locator('.cp-bar');
    await expect(bar).toBeVisible();
    // One row of controls and the count line: about 60 px, not four rows.
    expect((await bar.boundingBox())?.height ?? 999).toBeLessThan(90);
    await expect(page.getByTestId('export-all-highlights')).toHaveCount(0);
    await page.getByTestId('commonplace-filter').click();
    const sheet = page.getByTestId('commonplace-sheet');
    await expect(sheet.getByRole('button', { name: 'Stories' })).toBeVisible();
    await expect(sheet.getByRole('button', { name: /yellow highlights only/ })).toBeVisible();
    await expect(sheet.getByTestId('commonplace-sort')).toBeVisible();
    await sheet.getByRole('button', { name: 'Stories' }).click();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('commonplace-filter')).toHaveAttribute('data-on', '');
    await page.getByTestId('commonplace-more').click();
    await expect(page.getByRole('menu', { name: 'More' }).getByRole('menuitem', { name: /Export/ })).toBeVisible();
  });
});
