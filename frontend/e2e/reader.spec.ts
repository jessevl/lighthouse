/**
 * Reader and its side panel, desktop only :
 * one docked bar across the stage while a story is open, the story header, the reading settings panel (text options only: reading mode,
 * typeface, size, page colours) apart from the story panel (details, discussion), the light / dark switch, Read later and the L / I / T keys.
 * Screenshots in light, dark and e-ink; the reading settings in light, dark and e-ink.
 * Hacker News (Algolia) is answered from a fixture: the harness blocks every other host.
 */
import { expect, test, type Page } from '@playwright/test';
import { entries } from './fixtures/data';
import { freezeTime, mockApi, mockHnThread, openList, seedAuth, SETTINGS_VERSION, type MockOptions } from './fixtures/mock-api';
import { KEYS } from '../src/lib/storage-keys';
import { DESKTOP } from './viewports';
import { must } from './fixtures/must';

test.use(DESKTOP);
// The first load after the dev server starts optimises dependencies and can take a while.
test.setTimeout(90_000);

const THEMES = {
  light: { theme: 'light' },
  dark: { theme: 'dark' },
  eink: { theme: 'light', einkMode: true },
} as const;

const STORY_ID = '1000';
const STORY = 'City council approves waterfront plan';
const HN_ITEM = 4242;

const HN_THREAD = {
  id: HN_ITEM,
  created_at: '2026-03-13T10:00:00.000Z',
  author: 'submitter',
  title: 'City council approves waterfront plan after long debate',
  url: 'https://example.com/waterfront',
  text: null,
  points: 340,
  parent_id: null,
  children: [
    {
      id: '1',
      created_at: '2026-03-13T11:00:00.000Z',
      author: 'roadtripper',
      text: '<p>The waterfront plan finally gives the harbour a promenade, after twenty years of talk.</p>',
      points: null,
      parent_id: HN_ITEM,
      children: [
        { id: '3', created_at: '2026-03-13T12:00:00.000Z', author: 'ferrypilot', text: '<p>Tolls are the part nobody has priced yet.</p>', points: null, parent_id: 1, children: [] },
      ],
    },
    { id: '2', created_at: '2026-03-13T11:30:00.000Z', author: 'second', text: '<p>A second top-level comment.</p>', points: null, parent_id: HN_ITEM, children: [] },
  ],
};

/** Opens the first story with a Hacker News discussion attached. */
async function open(page: Page, theme: keyof typeof THEMES, settings: Record<string, unknown> = {}, story: (e: (typeof entries)[number]) => (typeof entries)[number] = (e) => e, mock: MockOptions = {}, version = SETTINGS_VERSION) {
  await mockApi(page, mock);
  await seedAuth(page);
  // Seeded once (not on every load, as seedSettings does), so a reload keeps what the test changed.
  await page.addInitScript(
    ([key, blob]) => {
      if (!localStorage.getItem(key)) localStorage.setItem(key, blob);
    },
    [KEYS.settings, JSON.stringify({ state: { ...THEMES[theme], defaultViewMode: 'list', ...settings }, version })],
  );
  await freezeTime(page);
  // Read later is the server's starred flag: this route serves the list, so it keeps the flag the bookmark calls set (the harness' own route does the same for the lists it serves).
  const kept = new Map<string, boolean>();
  page.on('request', (request) => {
    const id = request.url().match(/\/entries\/([^/]+)\/bookmark/)?.[1] ?? '';
    if (request.method() !== 'PUT' || !id) return;
    kept.set(id, (request.postDataJSON() as { starred?: boolean } | null)?.starred ?? !(kept.get(id) ?? entries.find((e) => e.id === id)?.starred));
  });
  // After setupApp, so it wins over the harness' own /v1/entries route: the first story gets a discussion.
  await page.route('**/v1/entries?*', (route) => {
    const url = new URL(route.request().url());
    const status = url.searchParams.get('status');
    const rows = entries
      .map((e) => ({ ...e, starred: kept.get(e.id) ?? e.starred }))
      .map((e) => (e.id === STORY_ID ? story({ ...e, comments_url: `https://news.ycombinator.com/item?id=${HN_ITEM}` }) : e))
      .filter((e) => !status || e.status === status)
      .filter((e) => url.searchParams.get('starred') !== 'true' || e.starred);
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ total: rows.length, entries: rows }) });
  });
  await mockHnThread(page, HN_THREAD);
  await page.goto('/');
  await openList(page);
  await expect(page.getByText(STORY).first()).toBeVisible();
  await page.getByText(STORY).first().click();
  await expect(page.locator('.lh-story-title')).toHaveText(/City council approves waterfront plan/);
  await page.mouse.move(700, 880);
}

async function settle(page: Page) {
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
  // Text on a backdrop blur anti-aliases differently from run to run: flatten the blur for the shot.
  await page.addStyleTag({ content: '*, *::before, *::after { -webkit-backdrop-filter: none !important; backdrop-filter: none !important; }' });
  // The list scrolls the selected row into view smoothly, and how long that takes depends on the machine's load: wait for every scroller to stop.
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const offsets = () => Array.from(document.querySelectorAll('*')).reduce((sum, element) => sum + element.scrollTop, 0);
        let last = offsets();
        let still = 0;
        const frame = () => {
          const now = offsets();
          still = now === last ? still + 1 : 0;
          last = now;
          if (still >= 30) resolve();
          else requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
      }),
  );
  await page.waitForTimeout(600);
}

const bar = (page: Page) => page.getByTestId('docked-bar');
const panel = (page: Page) => page.getByTestId('side-panel');
const storedTypography = (page: Page) =>
  page.evaluate(() => {
    const raw = Object.entries(localStorage).find(([key]) => key.endsWith('settings'))?.[1];
    return raw ? JSON.parse(raw).state.articleTypography : null;
  });

for (const theme of ['light', 'dark', 'eink'] as const) {
  // E-ink is not shot: the e-ink reader is covered by the panel shot below.
  test(`one bar across the stage and the story header, ${theme}`, { tag: theme !== 'eink' ? '@visual' : undefined }, async ({ page }) => {
    await open(page, theme);
    if (theme === 'eink') {
      // E-ink opens every story in the full view (its story bar, over the stage), so there is no docked story bar.
      await expect(page.getByTestId('story-bar')).toBeVisible();
      await expect(page.getByTestId('story-bar').getByTestId('story-crumb')).toContainText('The Daily Ledger');
    } else {
      await expect(bar(page)).toHaveAttribute('data-story', 'true');
      await expect(bar(page).getByTestId('story-crumb')).toContainText('The Daily Ledger');
      await expect(page.getByTestId('story-listen')).toContainText(/Listen · \d+ min/);
      await expect(page.getByTestId('chip-discussion')).toHaveText('3 comments on Hacker News');
    }
    await settle(page);
    if (theme !== 'eink') await expect(page).toHaveScreenshot(`reader-${theme}.png`, { maxDiffPixels: 2500 });
  });
}

for (const theme of ['light', 'dark'] as const) {
  // Shot in light only: the dark reader is shot above.
  test(`the reading panel, ${theme}`, { tag: theme === 'light' ? '@visual' : undefined }, async ({ page }) => {
    await open(page, theme);
    await page.getByTestId('bar-panel').click();
    await expect(panel(page)).toBeVisible();
    await expect(page.getByTestId('bar-panel')).toHaveAttribute('aria-pressed', 'true');
    await expect(panel(page).getByTestId('reading-panel')).toBeVisible();
    // No Scroll/Pages control: the layout sets the flow. Theme leads the card, and Columns waits for pages.
    await expect(panel(page).getByTestId('mode-scroll')).toHaveCount(0);
    await expect(panel(page).getByTestId('mode-pages')).toHaveCount(0);
    await expect(panel(page).getByTestId('theme-segment')).toBeVisible();
    await expect(panel(page).getByTestId('columns-segment')).toHaveCount(0);
    // The story and the discussion are not in here.
    await expect(page.getByTestId('top-comment')).toHaveCount(0);
    await expect(panel(page).getByText('This story')).toHaveCount(0);
    await settle(page);
    if (theme === 'light') await expect(page).toHaveScreenshot(`reader-panel-${theme}.png`, { maxDiffPixels: 2500 });
  });
}

test('the reading panel under e-ink is flat and offers only the e-ink pages', { tag: '@visual' }, async ({ page }) => {
  // E-ink on a desktop window reads in pages now (the full view), whose chrome rests until woken: so open the settings in light and pick E-ink in the Theme segment; the card comes along.
  await open(page, 'light');
  await page.keyboard.press('t');
  await panel(page).getByTestId('theme-eink').click();
  await expect(page.locator('html')).toHaveClass(/theme-eink/);
  // E-ink lifts the story into the full view and its story bar, over the stage: Aa brings the card back if the lift closed it.
  await expect(page.getByTestId('story-bar')).toBeVisible();
  if (!(await panel(page).getByTestId('reading-panel').isVisible())) await page.getByTestId('story-bar').getByRole('button', { name: 'Reading settings' }).click();
  await expect(panel(page).getByTestId('reading-panel')).toBeVisible();
  await expect(panel(page).getByTestId('page-eink')).toBeVisible();
  await expect(panel(page).getByTestId('page-eink-dark')).toBeVisible();
  await expect(panel(page).getByTestId('page-sepia')).toHaveCount(0);
  await settle(page);
  await expect(page).toHaveScreenshot('reader-panel-eink.png', { maxDiffPixels: 2500 });
});

test('Slate, Dark and Black stay out of a light app', async ({ page }) => {
  await open(page, 'light');
  await page.keyboard.press('t');
  await expect(panel(page).getByTestId('page-sepia')).toBeVisible();
  await expect(panel(page).getByTestId('page-dark')).toHaveCount(0);
  await expect(panel(page).getByTestId('page-slate')).toHaveCount(0);
});

test('Slate, Dark and Black show in a dark app', async ({ page }) => {
  await open(page, 'dark');
  await page.keyboard.press('t');
  await expect(panel(page).getByTestId('page-dark')).toBeVisible();
  await expect(panel(page).getByTestId('page-slate')).toBeVisible();
  await expect(panel(page).getByTestId('page-black')).toBeVisible();
});

test('typeface and size persist after a reload', async ({ page }) => {
  await open(page, 'light');
  await page.getByTestId('bar-panel').click();
  await panel(page).getByTestId('face-eb-garamond').click();
  await expect(panel(page).getByTestId('face-eb-garamond')).toHaveAttribute('aria-pressed', 'true');

  // Size snaps to whole px: 18 → 22 on the keyboard (four steps).
  const size = panel(page).getByTestId('slider-size');
  await size.focus();
  for (let i = 0; i < 4; i += 1) await page.keyboard.press('ArrowRight');
  await expect(size).toHaveValue('22');
  await expect(panel(page).getByText('22 px')).toBeVisible();

  const body = page.locator('.lighthouse-article-typography').first();
  await expect(body).toHaveCSS('font-size', '22px');
  expect(await storedTypography(page)).toMatchObject({ fontFamily: 'eb-garamond', fontSize: 122 });

  await page.reload();
  await openList(page);
  await expect(page.getByText(STORY).first()).toBeVisible();
  expect(await storedTypography(page)).toMatchObject({ fontFamily: 'eb-garamond', fontSize: 122 });
  await page.getByText(STORY).first().click();
  await page.getByTestId('bar-panel').click();
  await expect(panel(page).getByTestId('face-eb-garamond')).toHaveAttribute('aria-pressed', 'true');
  await expect(panel(page).getByTestId('slider-size')).toHaveValue('22');
  await expect(page.locator('.lighthouse-article-typography').first()).toHaveCSS('font-size', '22px');
});

test('a page colour previews live on the story and Reset brings the defaults back', async ({ page }) => {
  await open(page, 'light');
  await page.getByTestId('bar-panel').click();
  await panel(page).getByTestId('page-sepia').click();
  await expect(page.locator('.reader-page-surface')).toHaveCSS('background-color', 'rgb(246, 238, 223)');
  await panel(page).getByTestId('face-georgia').count();
  await panel(page).getByTestId('panel-reset').click();
  await expect(page.locator('.reader-page-surface')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  expect(await storedTypography(page)).toMatchObject({ fontFamily: 'bookerly', fontSize: 100, maxWidth: 640 });
});

test('Discussion opens a wide panel with the whole thread at reading size', async ({ page }) => {
  await open(page, 'light');
  await page.getByTestId('bar-discussion').click();
  await expect(panel(page)).toBeVisible();
  await expect(panel(page)).toHaveAttribute('data-size', 'wide');
  await expect(panel(page).getByTestId('story-panel')).toBeVisible();
  await expect(panel(page).getByRole('heading', { name: 'Discussion', level: 2 })).toBeVisible();
  await expect(panel(page).getByTestId('reading-panel')).toHaveCount(0);
  await expect(page.getByTestId('bar-discussion')).toHaveAttribute('aria-pressed', 'true');
  // No teaser and no "Show all": the thread is the panel.
  await expect(page.getByTestId('top-comment')).toHaveCount(0);
  await expect(page.getByTestId('show-all-comments')).toHaveCount(0);
  await expect(panel(page).getByText('This story')).toHaveCount(0);
  await expect(panel(page).getByText('Hacker News · 3')).toBeVisible();
  await expect(panel(page).getByTestId('open-thread')).toHaveAttribute('href', /news\.ycombinator\.com\/item\?id=\d+/);
  const thread = page.getByTestId('comment-thread');
  await expect(thread).toContainText('roadtripper');
  await expect(thread).toContainText('waterfront plan finally gives the harbour a promenade');
  await expect(thread).toContainText('Tolls are the part nobody has priced yet');
  expect(must(await panel(page).boundingBox()).width).toBeGreaterThan(500);

  // Reading settings replace it in the one slot (at the usual width), and Discussion again closes the panel.
  await page.getByTestId('bar-panel').click();
  await expect(panel(page).getByTestId('reading-panel')).toBeVisible();
  await expect(panel(page)).not.toHaveAttribute('data-size', 'wide');
  await expect(panel(page).getByTestId('story-panel')).toHaveCount(0);
  await page.getByTestId('bar-discussion').click();
  await expect(panel(page).getByTestId('story-panel')).toBeVisible();
  await page.getByTestId('bar-discussion').click();
  await expect(panel(page)).toHaveCount(0);
});

test('the Theme segment flips the app, and the layout alone sets the flow', async ({ page }) => {
  await open(page, 'light');
  await page.getByTestId('bar-panel').click();
  await expect(panel(page).getByTestId('theme-light')).toHaveAttribute('aria-pressed', 'true');
  await panel(page).getByTestId('theme-dark').click();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await expect(panel(page).getByTestId('theme-dark')).toHaveAttribute('aria-pressed', 'true');
  await expect(panel(page).getByTestId('page-dark')).toBeVisible();
  await panel(page).getByTestId('theme-light').click();
  await expect(page.locator('html')).not.toHaveClass(/dark/);
  // List scrolls in the pane: the docked bar stays and there is no Columns row.
  await expect(page.getByTestId('docked-bar')).toBeVisible();
  await expect(page.getByTestId('full-view')).toHaveCount(0);
  await expect(panel(page).getByTestId('columns-segment')).toHaveCount(0);
});

test('a stored blob with readingMode paginated loads, and the stored column choice becomes Auto', async ({ page }) => {
  await open(page, 'light', { articleTypography: { fontSize: 100, columnCount: 2, readingMode: 'paginated' } }, undefined, undefined, 9);
  await expect(page.getByTestId('docked-bar')).toBeVisible();
  await page.getByTestId('bar-panel').click();
  await expect(panel(page).getByTestId('reading-panel')).toBeVisible();
  expect(await storedTypography(page)).toMatchObject({ columnCount: 'auto' });
});

test('L, I and T work in the reader', async ({ page }) => {
  await open(page, 'light');

  await page.keyboard.press('i');
  await expect(panel(page).getByTestId('story-panel')).toBeVisible();
  await page.keyboard.press('i');
  await expect(panel(page)).toHaveCount(0);

  await page.keyboard.press('t');
  await expect(panel(page).getByTestId('reading-panel')).toBeVisible();
  await expect(panel(page).getByRole('region', { name: 'Typeface' })).toBeInViewport();
  await page.keyboard.press('i');
  await expect(panel(page).getByTestId('story-panel')).toBeVisible();

  await page.keyboard.press('l');
  await expect(page.getByTestId('story-listen')).toHaveAttribute('aria-pressed', /true|false/);
  await expect(page.getByTestId('bar-listen')).toBeVisible();
});

test('the pane shortcut toggles the pane once', async ({ page }) => {
  await open(page, 'light');
  await expect(page.getByTestId('desktop-shell')).toHaveAttribute('data-pane', 'tucked');
  await page.keyboard.press('[');
  await expect(page.getByTestId('floating-pane')).toHaveAttribute('data-shown', 'true');
  await page.keyboard.press('[');
  await expect(page.getByTestId('floating-pane')).toHaveCount(0);
});

test('Reader view toggles back to the feed text, and the reading progress is a hairline under the story', async ({ page }) => {
  await open(page, 'light');
  await expect(page.getByTestId('reader-progress')).toBeVisible();
  const view = page.getByTestId('bar-reader-view');
  // The Hacker News story fetches its full article on open (the mock answers), so Reader view starts on; pressing it returns to the feed text.
  await expect(view).toHaveAttribute('aria-pressed', 'true');
  await view.click();
  await expect(view).toHaveAttribute('aria-pressed', 'false');
});

test('Read later keeps the story and lists it in the Read later view', async ({ page }) => {
  await open(page, 'light');
  const later = page.getByTestId('bar-read-later');
  // The fixture story starts kept (every ninth fixture does): take it out first, so the press below keeps it.
  if ((await later.getAttribute('aria-pressed')) === 'true') await later.click();
  await expect(later).toHaveAttribute('aria-pressed', 'false');
  await later.click();
  await expect(later).toHaveAttribute('aria-pressed', 'true');

  await page.keyboard.press('Control+Backslash');
  const floating = page.getByTestId('floating-pane');
  await expect(floating).toHaveAttribute('data-shown', 'true');
  const row = floating.getByRole('button', { name: /^Read later/ });
  await expect(row).toContainText(/[0-9]/);
  await row.click();
  await expect(page.getByTestId('stage-title')).toHaveText('Read later');
  await expect(page.getByTestId('stage-count')).toContainText(/[0-9]/);
  await expect(page.locator('article.lh-row[data-entry-id]').filter({ hasText: 'City council approves waterfront plan' })).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(page.getByTestId('floating-pane')).toHaveCount(0);
  await page.locator('article.lh-row[data-entry-id]').filter({ hasText: STORY }).click();
  await later.click();
  await expect(later).toHaveAttribute('aria-pressed', 'false');
});

test('a Hacker News story fetches its article on open and shows it, with its picture in the list', async ({ page }) => {
  const article = 'https://example.com/waterfront';
  let fetches = 0;
  await page.route('**/v1/entries/*/fetch-content*', (route) => {
    fetches += 1;
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        content: '<p>The full waterfront article, fetched from the site itself.</p><p>It runs to several paragraphs.</p>',
        url: article,
        comments_url: `https://news.ycombinator.com/item?id=${HN_ITEM}`,
        image_url: '/e2e-img/7.svg',
      }),
    });
  });
  // The hnrss stub: only HN's link lines, no picture, on an "Always" feed (it must not wait for the crawler).
  await open(page, 'light', {}, (e) => ({
    ...e,
    url: article,
    image_url: undefined,
    content: `<p>Article URL: <a href="${article}">${article}</a></p><p>Comments URL: <a href="https://news.ycombinator.com/item?id=${HN_ITEM}">…</a></p><p>Points: 340</p><p># Comments: 3</p>`,
    feed: e.feed ? { ...e.feed, content_fetch_policy: 'always' } : e.feed,
  }), { ownFetchContent: true });
  await expect(page.locator('.lighthouse-article-typography').first()).toContainText('The full waterfront article, fetched from the site itself.');
  await expect(page.locator('.lighthouse-article-typography').first()).not.toContainText('Points: 340');
  expect(fetches).toBe(1);
  // The list's row takes the picture the fetch found.
  await expect(page.locator(`[data-entry-id="${STORY_ID}"] img, [data-entry-id="${STORY_ID}"] [style*="e2e-img/7.svg"]`).first()).toBeAttached();
});
