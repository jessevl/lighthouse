/**
 * Read later is the server bookmark: the button sends an idempotent
 * `PUT /entries/:id/bookmark {starred}`, makes a copy and lists the story in Read later; offline the change is queued as
 * `set-bookmark` and flushes when the connection returns; the one-time Starred merge shows one toast.
 * The mock API keeps `starred` per entry and records every bookmark call.
 */
import { expect, test, type Page } from '@playwright/test';
import { entries } from './fixtures/data';
import { openList, setupApp, type MockOptions } from './fixtures/mock-api';
import { KEYS } from '../src/lib/storage-keys';
import { DESKTOP } from './viewports';
import { must } from './fixtures/must';

test.use(DESKTOP);
test.setTimeout(90_000);

/** A story the fixture has not starred. */
const STORY = must(entries.find((e) => !e.starred && e.status === 'unread' && e.id !== '1000'), 'an unread entry');

async function open(page: Page, options: MockOptions) {
  await setupApp(page, { theme: 'light' }, options);
  await page.goto('/');
  // The app starts on Today; the stories are picked from the list.
  await openList(page);
}

const queuedTypes = (page: Page) =>
  page.evaluate((key) => (JSON.parse(localStorage.getItem(key) || '[]') as { type: string }[]).map((q) => q.type), KEYS.syncQueue);

async function keepOpenStory(page: Page, expected: 'true' | 'false') {
  await page.getByText(STORY.title).first().click();
  await expect(page.locator('.lh-story-title')).toHaveText(STORY.title);
  await page.getByTestId('bar-read-later').click();
  await expect(page.getByTestId('bar-read-later')).toHaveAttribute('aria-pressed', expected);
}

test.describe('Read later data', () => {
  test('keeps a story with PUT {starred:true}, lists it, and takes it away with {starred:false}', async ({ page }) => {
    const bookmarkCalls: NonNullable<MockOptions['bookmarkCalls']> = [];
    await open(page, { bookmarkCalls });

    await keepOpenStory(page, 'true');
    await expect.poll(() => bookmarkCalls).toEqual([{ id: STORY.id, body: { starred: true } }]);
    await page.keyboard.press('Escape');

    // The copy is on this device and the story is in the Read later view.
    await page.getByTestId('pane').getByRole('button', { name: /^Read later/ }).click();
    await expect(page.getByText(STORY.title).first()).toBeVisible();
    const copies = await page.evaluate((key) => (JSON.parse(localStorage.getItem(key) || '[]') as { type: string; id: string }[]).filter((i) => i.type === 'article').map((i) => i.id), KEYS.offlineItems);
    expect(copies).toContain(String(STORY.id));

    // A second press clears the flag and drops the copy.
    await page.getByText(STORY.title).first().click();
    await page.getByTestId('bar-read-later').click();
    await expect(page.getByTestId('bar-read-later')).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(() => bookmarkCalls.at(-1)).toEqual({ id: STORY.id, body: { starred: false } });
    await expect
      .poll(() => page.evaluate(([key, id]) => (JSON.parse(localStorage.getItem(key) || '[]') as { id: string }[]).some((i) => i.id === id), [KEYS.offlineItems, String(STORY.id)]))
      .toBe(false);
  });

  test('offline it queues set-bookmark, keeps the copy, and sends the flag when the connection returns', async ({ page, context }) => {
    const bookmarkCalls: NonNullable<MockOptions['bookmarkCalls']> = [];
    await open(page, { bookmarkCalls });
    await page.getByText(STORY.title).first().click();
    await expect(page.locator('.lh-story-title')).toHaveText(STORY.title);

    await context.setOffline(true);
    await page.getByTestId('bar-read-later').click();
    await expect(page.getByTestId('bar-read-later')).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => queuedTypes(page)).toContain('set-bookmark');
    expect(bookmarkCalls).toEqual([]);

    await context.setOffline(false);
    await expect.poll(() => bookmarkCalls, { timeout: 15_000 }).toEqual([{ id: STORY.id, body: { starred: true } }]);
    await expect.poll(() => queuedTypes(page)).not.toContain('set-bookmark');
  });

  test('the one-time merge shows one toast and no toast after a reload', async ({ page }) => {
    // An existing device: it kept one story before the merge, so the notice applies.
    await page.addInitScript(([key]) => {
      if (!localStorage.getItem(key)) {
        localStorage.setItem(key, JSON.stringify([{ type: 'article', id: 'article-old', title: 'Old', cacheKey: 'lh-old', savedAt: 1, sizeBytes: 1 }]));
      }
    }, [KEYS.offlineItems]);
    await open(page, { readLaterMigration: true });
    const toast = page.getByText(/Starred and Read later are one list now: \d+ stories? in Read later\./);
    await expect(toast).toBeVisible();
    await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), KEYS.readLaterMerged)).toBe('done');

    // A reload starts on Today again, which has no pane.
    await page.reload();
    await expect(page.getByTestId('edition')).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(1500);
    await expect(toast).toHaveCount(0);
  });
});
