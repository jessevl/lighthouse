/**
 * Watch later opens with the little cinema's band: the next video, its progress, a real Play button, the summary line and the cinema's picture. Reduced motion, so the picture is one still frame.
 */
import { expect, test } from '@playwright/test';
import { entries } from './fixtures/data';
import { setupApp } from './fixtures/mock-api';
import { DESKTOP } from './viewports';
import { must } from './fixtures/must';

const FIRST = must(entries.find((e) => e.id === '1000'), 'entry 1000');

test.use(DESKTOP);

test('Watch later opens with the cinema band: the next video, the summary line and the picture', async ({ page }) => {
  await setupApp(page, { theme: 'light' });
  const video = (id: number, fraction: number) => ({ ...FIRST, id, title: `Hand tools for small boats ${id}`, feed: { id: '3', title: 'Workbench' }, duration: 1080, progress: fraction ? { seconds: 1080 * fraction, fraction, duration: 1080, updated_at: 1 } : null, enclosures: [], media_meta: { video_id: `v${id}` } });
  const items = [video(11, 0.25), video(12, 0), video(13, 0)].map((entry, i) => ({ id: i + 1, queue: 'watch_later', kind: 'video', entry_id: entry.id, ref: '', title: '', position: i + 1, added_at: 0, entry }));
  await page.route('**/v1/queue?*', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items }) }));
  await page.route('**/v1/media/summary', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ listen: { new: 0, up_next: 0 }, watch: { new: 4, watch_later: 3, left_out: { shorts: 0, live: 0 } } }) }));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.getByTestId('rail').getByRole('button', { name: 'Watch', exact: true }).click();
  await page.getByRole('button', { name: /^Watch later/ }).first().click();
  const band = page.getByTestId('watch-band');
  await expect(band).toContainText('Hand tools for small boats 11');
  await expect(band).toContainText('Continue watching');
  await expect(band.getByRole('button', { name: '4 new' })).toBeVisible();
  await expect(band.getByTestId('watch-pills')).toContainText('Then 2 more');
  await expect(band.getByTestId('watch-band-play')).toBeVisible();
  await expect(page.getByTestId('cinema')).toBeVisible();
});
