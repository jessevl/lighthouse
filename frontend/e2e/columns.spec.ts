/**
 * Columns you can trust: with Columns untouched (Auto), a story in the paged full view takes two columns when the
 * window has the room (1440) and one when it does not (900), and the Aa card says so: "Auto · N here", following the resize.
 * The room is the reader's width less its gutters, so the choice never changes it.
 */
import { expect, test, type Page } from '@playwright/test';
import { entries } from './fixtures/data';
import { freezeTime, mockApi, openList, seedAuth } from './fixtures/mock-api';
import { KEYS } from '../src/lib/storage-keys';

// The screen stays a real desktop one, so a touch test machine keeps the desktop shell.
const at = (width: number) => ({ viewport: { width, height: 900 }, screen: { width: 1920, height: 1080 } });
test.setTimeout(90_000);

const STORY = 'City council approves waterfront plan';
const LONG = Array.from({ length: 60 }, (_, i) => `<p>Paragraph ${i + 1}. The waterfront plan gives the harbour a promenade, after twenty years of talk, and the council voted it through after a long debate over tolls, ferries and the old cannery.</p>`).join('');

async function openFullView(page: Page) {
  await mockApi(page);
  await seedAuth(page);
  await page.addInitScript(
    ([key, blob]) => {
      if (!localStorage.getItem(key)) localStorage.setItem(key, blob);
    },
    [KEYS.settings, JSON.stringify({ state: { theme: 'light', defaultViewMode: 'list', readerToolbarHideDelay: 0 }, version: 19 })],
  );
  await freezeTime(page);
  await page.route('**/v1/entries?*', (route) => {
    const url = new URL(route.request().url());
    const status = url.searchParams.get('status');
    const rows = entries.map((e) => (e.id === '1000' ? { ...e, content: LONG } : e)).filter((e) => !status || e.status === status);
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ total: rows.length, entries: rows }) });
  });
  await page.goto('/');
  await openList(page);
  await expect(page.getByText(STORY).first()).toBeVisible();
  await page.getByText(STORY).first().click();
  await page.keyboard.press('f');

}

test.describe('1440', () => {
  test.use(at(1440));
  test('Auto gives two columns and the card says Auto · 2 here', async ({ page }) => {
    await openFullView(page);
    const capsule = page.getByTestId('story-bar');
    await expect(page.locator('[data-article-layout]')).toHaveAttribute('data-columns', '2');
    await capsule.getByRole('button', { name: 'Reading settings' }).click();
    await expect(page.getByTestId('columns-auto')).toHaveText('Auto · 2 here');
    await expect(page.getByTestId('columns-2')).toBeEnabled();
  });
});

// A fresh load at 900: a resize after load can flip the shell to the phone one, which has its own flow.
test.describe('900', () => {
  test.use(at(900));
  test('Auto gives one column, and the card says Auto · 1 here', async ({ page }) => {
    await openFullView(page);
    const capsule = page.getByTestId('story-bar');
    await expect(page.locator('[data-article-layout]')).toHaveAttribute('data-columns', '1');
    await capsule.getByRole('button', { name: 'Reading settings' }).click();
    await expect(page.getByTestId('columns-auto')).toHaveText('Auto · 1 here');
  });
});
