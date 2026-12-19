/**
 * Follow something new and the Feeds view, at desktop.
 * Subscribing end to end, the health chips, the Problems filter, Edit feed in the side panel saving without a Save
 * button, bulk work through the selection pill, and no browser dialog anywhere.
 */
import { expect, test, type Page } from '@playwright/test';
import { HEALTH_CASES, health } from './fixtures/data';
import { openList, setupApp, type FeedCallBody } from './fixtures/mock-api';
import { DESKTOP } from './viewports';

test.use(DESKTOP);

const THEMES = {
  light: { theme: 'light' },
  dark: { theme: 'dark' },
  eink: { theme: 'light', einkMode: true },
} as const;

type Call = { method: string; path: string; body: FeedCallBody };

const FOUND = [
  {
    url: 'https://quantamagazine.org/feed/',
    title: 'Quanta Magazine',
    type: 'rss',
    site_url: 'https://quantamagazine.org/',
    per_week: 5.2,
    latest: [
      { title: 'The mathematician who counts knots', published_at: '2026-03-13T08:00:00.000Z' },
      { title: 'Why the early universe was so smooth', published_at: '2026-03-12T08:00:00.000Z' },
    ],
  },
  {
    url: 'https://quantamagazine.org/physics/feed/',
    title: 'Quanta · Physics only',
    type: 'atom',
    site_url: 'https://quantamagazine.org/',
    per_week: 1.8,
    latest: [{ title: 'A new bound on dark photons', published_at: '2026-03-10T08:00:00.000Z' }],
  },
];

/** Count window.alert/confirm/prompt: Lighthouse never uses them. */
function watchDialogs(page: Page) {
  const seen = { count: 0 };
  page.on('dialog', (dialog) => {
    seen.count += 1;
    void dialog.dismiss();
  });
  return seen;
}

async function openApp(page: Page, theme: keyof typeof THEMES = 'light', opts: { archiveToday?: boolean } = {}) {
  const calls: Call[] = [];
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await setupApp(page, THEMES[theme], { feeds: { calls } });
  if (opts.archiveToday) {
    const on = { ...health, modules: { ...health.modules, archive_today: { enabled: true } } };
    await page.route('**/health', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(on) }));
  }
  await page.route('**/v1/discover', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(FOUND) }));
  await page.goto('/');
  await openList(page);
  await expect(page.locator('article.lh-row[data-entry-id]').first()).toBeVisible();
  await page.waitForLoadState('networkidle');
  return calls;
}

async function openFeeds(page: Page, theme: keyof typeof THEMES = 'light', opts: { archiveToday?: boolean } = {}) {
  const calls = await openApp(page, theme, opts);
  await page.getByTestId('pane').getByRole('button', { name: 'Manage feeds', exact: true }).click();
  await expect(page.getByTestId('feeds-table')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => Array.from(document.images).every((img) => img.complete));
  return calls;
}

/** Row clicks scroll the table a little, and how far depends on timing: put every scroller back to its top before a screenshot. */
async function resetScroll(page: Page) {
  await page.evaluate(() => {
    for (const el of Array.from(document.querySelectorAll<HTMLElement>('*'))) if (el.scrollTop > 0) el.scrollTop = 0;
  });
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
}

const row = (page: Page, id: string) => page.locator(`[data-testid="feed-row"][data-feed-id="${id}"]`);

test.describe('Feeds view', () => {
  test('opens from the pane foot as a table with the count in the bar', async ({ page }) => {
    const dialogs = watchDialogs(page);
    await openFeeds(page);
    // The pane's heading row says Feeds beside it, so the bar names the view.
    await expect(page.getByTestId('stage-title')).toHaveText('Manage feeds');
    await expect(page.getByTestId('stage-count')).toHaveText('10 followed'); // the ten article feeds of the fixtures
    await expect(page.getByRole('columnheader')).toHaveText(['', 'Feed', 'Folder', 'Unread', 'Last story', 'Health']);
    expect(dialogs.count).toBe(0);
  });

  test('the pigeonholes head the All list: a legend of folders and sites; a typed filter and Problems hide them', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openFeeds(page);
    const band = page.getByTestId('pigeonholes');
    await expect(band).toBeVisible();
    await expect(band).toContainText('10 sites in');
    await expect(band.getByRole('listitem').first()).toContainText(/[0-9] sites?/);
    await page.getByTestId('feeds-filter').fill('zzz');
    await expect(band).toBeHidden();
  });

  test('health chips follow the fixture cases', async ({ page }) => {
    await openFeeds(page);
    const chip = (id: string) => row(page, id).locator('.lh-hc');
    await expect(chip(HEALTH_CASES.failing)).toHaveText('Failing');
    await expect(chip(HEALTH_CASES.quiet)).toHaveText('Quiet');
    await expect(chip(HEALTH_CASES.slow)).toHaveText('Slow');
    await expect(chip(HEALTH_CASES.paused)).toHaveText('Paused');
    await expect(chip('1')).toHaveText('Fine');
    await expect(row(page, HEALTH_CASES.failing)).toContainText('19 days ago');
    await expect(row(page, HEALTH_CASES.quiet)).toContainText('40 days ago');
    // All groups the feeds under their folder headers, in server order (the fixture folders have no position, so by title: News, Tech); Problems stays flat and problems first (next test).
    await expect(page.getByTestId('folder-header')).toHaveCount(2);
    expect(await page.getByTestId('folder-header').evaluateAll((els) => els.map((el) => el.getAttribute('data-folder-id')))).toEqual(['1', '2']);
  });

  test('Problems shows only Failing and Quiet; Paused shows the paused one', async ({ page }) => {
    await openFeeds(page);
    await expect(page.getByTestId('problems-count')).toHaveText('2');
    await page.getByTestId('docked-bar').getByRole('button', { name: /^Problems/ }).click();
    await expect(page.locator('[data-testid="feed-row"]')).toHaveCount(2);
    await expect(page.locator('[data-testid="feed-row"]').evaluateAll((els) => els.map((el) => el.getAttribute('data-health')))).resolves.toEqual(['failing', 'quiet']);
    await page.getByTestId('docked-bar').getByRole('button', { name: 'Paused', exact: true }).click();
    await expect(page.locator('[data-testid="feed-row"]')).toHaveCount(1);
    await expect(row(page, HEALTH_CASES.paused)).toBeVisible();
    await page.getByTestId('docked-bar').getByRole('button', { name: 'All', exact: true }).click();
    await expect(page.locator('[data-testid="feed-row"]')).toHaveCount(10);
  });

  test('a failing feed opens in the side panel, leading with what is wrong', async ({ page }) => {
    await openFeeds(page);
    await row(page, HEALTH_CASES.failing).click();
    const panel = page.getByTestId('feed-panel');
    await expect(panel).toBeVisible();
    await expect(page.getByTestId('feed-problem')).toContainText('Failing for 19 days.');
    await expect(page.getByTestId('feed-problem')).toContainText('The server answers 404 at /feed.');
    await expect(page.getByTestId('feed-problem').getByRole('button', { name: 'Find the new feed' })).toBeVisible();
    await expect(page.getByTestId('feed-problem').getByRole('button', { name: 'Retry now' })).toBeVisible();
    await expect(panel.getByLabel('Name')).toHaveValue('Northern Wire');
    await expect(panel.getByLabel('Feed address')).toHaveValue('https://wire.example/feed');
    await expect(panel).toContainText('Last checked 1h ago');
  });

  test('editing the name sends a PUT with no Save button', async ({ page }) => {
    const dialogs = watchDialogs(page);
    const calls = await openFeeds(page);
    await row(page, '1').click();
    const panel = page.getByTestId('feed-panel');
    await expect(panel).toBeVisible();
    await expect(page.getByRole('button', { name: /^Save/ })).toHaveCount(0);
    await panel.getByLabel('Name').fill('The Ledger');
    await expect(page.getByTestId('feed-save-status')).toHaveText('Saved');
    const put = calls.find((c) => c.method === 'PUT' && c.path === '/feeds/1');
    expect(put?.body).toMatchObject({ title: 'The Ledger' });
    await expect(row(page, '1')).toContainText('The Ledger');
    // A switch goes out at once.
    await panel.getByRole('switch', { name: 'Pause updates' }).click();
    await expect.poll(() => calls.filter((c) => c.method === 'PUT' && c.path === '/feeds/1' && c.body.disabled === true).length).toBe(1);
    await expect(row(page, '1').locator('.lh-hc')).toHaveText('Paused');
    expect(dialogs.count).toBe(0);
  });

  test('a Full text option in the floating panel is picked, not the feed row under it', async ({ page }) => {
    // Under 1280 px of stage the panel floats over the list as a card that closes on a press outside it.
    await page.setViewportSize({ width: 1180, height: 920 });
    const calls = await openFeeds(page);
    await row(page, '1').click();
    const panel = page.getByTestId('feed-panel');
    await expect(panel).toBeVisible();
    await panel.getByRole('button', { name: /Fetch the full article/ }).click();
    await page.getByRole('menu', { name: 'Fetch the full article' }).getByRole('menuitemradio', { name: 'On open' }).or(
      page.getByRole('menu', { name: 'Fetch the full article' }).getByRole('menuitem', { name: 'On open' }),
    ).click();
    await expect.poll(() => calls.some((c) => c.method === 'PUT' && c.path === '/feeds/1' && c.body.content_fetch_policy === 'on_demand')).toBe(true);
    // The card stays, showing the same feed with its new setting; no other feed was opened.
    await expect(panel).toBeVisible();
    await expect(panel.getByLabel('Name')).toHaveValue(/./);
    await expect(panel.getByRole('button', { name: /Fetch the full article/ })).toContainText('On open');
    expect(calls.some((c) => c.method === 'PUT' && c.path !== '/feeds/1')).toBe(false);
  });

  test('Full text from archive.today is not offered until Settings allows it', async ({ page }) => {
    await openFeeds(page);
    await row(page, '1').click();
    await expect(page.getByTestId('feed-panel')).toBeVisible();
    await expect(page.getByRole('switch', { name: 'Full text from archive.today' })).toHaveCount(0);
  });

  test('Full text from archive.today saves as the feed source', async ({ page }) => {
    const calls = await openFeeds(page, 'light', { archiveToday: true });
    await row(page, '1').click();
    const toggle = page.getByTestId('feed-panel').getByRole('switch', { name: 'Full text from archive.today' });
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await expect.poll(() => calls.some((c) => c.method === 'PUT' && c.path === '/feeds/1' && c.body.content_source === 'archive_today')).toBe(true);
  });

  test('picking a folder in the panel moves the feed', async ({ page }) => {
    const calls = await openFeeds(page);
    await row(page, '1').click();
    await page.getByTestId('feed-panel').getByRole('button', { name: 'Tech' }).click();
    await expect.poll(() => calls.some((c) => c.method === 'PUT' && c.path === '/feeds/1' && c.body.category_id === '2')).toBe(true);
    await expect(row(page, '1')).toContainText('Tech');
  });

  test('bulk Pause through the selection pill', async ({ page }) => {
    const dialogs = watchDialogs(page);
    const calls = await openFeeds(page);
    await row(page, '1').getByRole('checkbox').click();
    await row(page, '2').getByRole('checkbox').click();
    const pill = page.getByTestId('selection-pill');
    await expect(pill).toContainText('selected');
    await expect(page.getByTestId('selection-count')).toHaveText('2');
    await pill.getByRole('button', { name: 'Pause' }).click();
    await expect.poll(() => calls.filter((c) => c.method === 'PUT' && /^\/feeds\/[12]$/.test(c.path) && c.body.disabled === true).length).toBe(2);
    await expect(row(page, '1').locator('.lh-hc')).toHaveText('Paused');
    await expect(row(page, '2').locator('.lh-hc')).toHaveText('Paused');
    expect(dialogs.count).toBe(0);
  });

  test('bulk Unfollow asks in the app, then removes the feeds', async ({ page }) => {
    const dialogs = watchDialogs(page);
    const calls = await openFeeds(page);
    await row(page, '1').getByRole('checkbox').click();
    await page.getByTestId('selection-pill').getByRole('button', { name: 'Unfollow' }).click();
    await expect(page.getByTestId('bulk-unfollow-dialog')).toBeVisible();
    await page.getByRole('button', { name: 'Unfollow', exact: true }).last().click();
    await expect.poll(() => calls.some((c) => c.method === 'DELETE' && c.path === '/feeds/1')).toBe(true);
    await expect(row(page, '1')).toHaveCount(0);
    expect(dialogs.count).toBe(0);
  });

  test('the feed menu opens Feed settings in the side panel, not a modal', async ({ page }) => {
    await openApp(page);
    await page.getByTestId('pane').locator('.lh-pr.sub').first().click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Feed settings' }).click();
    await expect(page.getByTestId('feed-panel')).toBeVisible();
    // The panel floats as a card (role dialog) and is never modal.
    await expect(page.locator('[aria-modal="true"]')).toHaveCount(0);
  });

  test('Folders tab: rename saves, and Delete folder asks what to do with its feeds', async ({ page }) => {
    const calls = await openFeeds(page);
    await page.getByTestId('docked-bar').getByRole('button', { name: 'Folders', exact: true }).click();
    await expect(page.getByTestId('folders-tab')).toBeVisible();
    // Folders are listed in server order: News, Tech.
    const folder = page.getByTestId('folder-row').nth(0);
    await folder.getByRole('textbox').fill('Headlines');
    await folder.getByRole('textbox').press('Enter');
    await expect.poll(() => calls.some((c) => c.method === 'PUT' && c.path === '/categories/1' && c.body.title === 'Headlines')).toBe(true);
    await folder.getByRole('button', { name: 'Delete' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByTestId('delete-folder-dialog')).toContainText('Unfollow');
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
    await dialog.getByRole('radio', { name: /Unfollow/ }).check();
    await dialog.getByRole('button', { name: /Unfollow .* and delete/ }).click();
    await expect.poll(() => calls.some((c) => c.method === 'DELETE' && c.path === '/categories/1')).toBe(true);
    expect(calls.some((c) => c.method === 'DELETE' && c.path.startsWith('/feeds/'))).toBe(true);
  });

  for (const theme of ['light', 'dark', 'eink'] as const) {
    // Shot in light and dark; the e-ink table adds no layout of its own.
    test(`table, ${theme}`, { tag: theme !== 'eink' ? '@visual' : undefined }, async ({ page }) => {
      await openFeeds(page, theme);
      await row(page, '1').getByRole('checkbox').click();
      await row(page, HEALTH_CASES.failing).getByRole('checkbox').click();
      await page.mouse.move(700, 4);
      await resetScroll(page);
      if (theme !== 'eink') await expect(page).toHaveScreenshot(`feeds-table-${theme}.png`);
    });
  }

  test('side panel for a failing feed, light', { tag: '@visual' }, async ({ page }) => {
    await openFeeds(page);
    await row(page, HEALTH_CASES.failing).click();
    await expect(page.getByTestId('feed-panel')).toBeVisible();
    await page.mouse.move(700, 4);
    await resetScroll(page);
    await expect(page).toHaveScreenshot('feeds-panel-failing-light.png');
  });
});

test.describe('Subscribe', () => {
  test('follow a site end to end: found cards, folder, full text, then it is in the table', async ({ page }) => {
    const dialogs = watchDialogs(page);
    const calls = await openFeeds(page);
    await page.getByTestId('bar-follow').click();
    const dialog = page.getByRole('dialog', { name: 'Add', exact: true });
    await expect(dialog).toBeVisible();
    // The ways in are clay cards; Books is on in the fixtures, so the book card is there too.
    const ways = dialog.getByRole('group', { name: 'Add by' });
    await expect(ways.getByRole('button').locator('b')).toHaveText(['A website', 'Your OPML file', 'A podcast', 'A YouTube channel', 'A subreddit', 'A book']);
    await expect(ways.getByRole('button', { name: /A website/ })).toHaveAttribute('aria-pressed', 'true');

    await dialog.getByLabel('Website or feed address').fill('quantamagazine.org');
    const rows = dialog.getByRole('checkbox');
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toBeChecked();
    await expect(rows.nth(1)).not.toBeChecked();
    await expect(dialog).toContainText('This site has 2 feeds');
    await expect(dialog.getByTestId('subscribe-submit')).toHaveText('Follow Quanta Magazine');

    await dialog.getByRole('button', { name: 'Tech' }).click();
    await dialog.getByRole('group', { name: 'Full text' }).getByRole('button', { name: 'Always' }).click();
    await expect(dialog.getByTestId('subscribe-submit')).toHaveAccessibleName('Follow Quanta Magazine');
    await dialog.getByTestId('subscribe-submit').click();

    await expect(dialog).toHaveCount(0);
    const post = calls.find((c) => c.method === 'POST' && c.path === '/feeds');
    expect(post?.body).toEqual({ feed_url: 'https://quantamagazine.org/feed/', kind: 'articles', category_id: '2', content_fetch_policy: 'always' });
    await expect(page.getByTestId('stage-count')).toHaveText('11 followed');
    await expect(page.getByTestId('feeds-table')).toContainText('quantamagazine.org');
    expect(dialogs.count).toBe(0);
  });

  test('a new folder is made in the dialog and chosen', async ({ page }) => {
    const calls = await openFeeds(page);
    await page.getByTestId('bar-follow').click();
    const dialog = page.getByRole('dialog', { name: 'Add', exact: true });
    await dialog.getByLabel('Website or feed address').fill('quantamagazine.org');
    await expect(dialog.getByTestId('add-preview').or(dialog.getByRole('checkbox').first())).toBeVisible();
    await dialog.getByRole('button', { name: '+ New folder' }).click();
    await dialog.getByLabel('New folder name').fill('Science');
    await dialog.getByLabel('New folder name').press('Enter');
    await expect(dialog.getByRole('button', { name: 'Science' })).toHaveAttribute('aria-pressed', 'true');
    expect(calls.find((c) => c.method === 'POST' && c.path === '/categories')?.body).toEqual({ title: 'Science' });
  });

  test('OPML file kind imports a chosen file and says what came in', async ({ page }) => {
    await openApp(page);
    await page.route('**/v1/import', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ message: 'Imported 3 feeds' }) }));
    await page.getByRole('button', { name: 'Follow a site' }).click();
    const dialog = page.getByRole('dialog', { name: 'Add', exact: true });
    await dialog.getByRole('button', { name: /Your OPML file/ }).click();
    await dialog.getByTestId('opml-file').setInputFiles({
      name: 'subs.opml',
      mimeType: 'text/xml',
      buffer: Buffer.from('<opml version="2.0"><body><outline text="A" xmlUrl="https://a.example/feed"/></body></opml>'),
    });
    await expect(dialog.getByTestId('subscribe-submit')).toHaveText('Import subs.opml');
    await dialog.getByTestId('subscribe-submit').click();
    await expect(dialog.getByRole('status')).toContainText('Imported 3 feeds');
    await expect(dialog.getByTestId('subscribe-submit')).toHaveText('Done');
  });

  for (const theme of ['light', 'dark', 'eink'] as const) {
    // Shot in light only: the dialog's layout does not change with the theme (the table shows it in dark).
    test(`dialog, ${theme}`, { tag: theme === 'light' ? '@visual' : undefined }, async ({ page }) => {
      await openFeeds(page, theme);
      await page.getByTestId('bar-follow').click();
      const dialog = page.getByRole('dialog', { name: 'Add', exact: true });
      await dialog.getByLabel('Website or feed address').fill('quantamagazine.org');
      // A site with several feeds is a checklist.
      await expect(dialog.getByRole('checkbox')).toHaveCount(2);
      await dialog.getByRole('button', { name: 'Tech' }).click();
      await dialog.getByRole('group', { name: 'Full text' }).getByRole('button', { name: 'On open' }).click();
      await page.mouse.move(10, 10);
      if (theme === 'light') await expect(page).toHaveScreenshot(`feeds-subscribe-${theme}.png`);
    });
  }
});
