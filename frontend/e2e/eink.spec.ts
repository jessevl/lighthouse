/**
 * E-ink acceptance: key screens are loaded under e-ink and checked for what e-ink forbids.
 * No element may compute a box-shadow or a backdrop-filter, and nothing may be animating once the page has settled. Only invisible
 * elements (display:none, visibility:hidden, zero size) are left out of the check. The list also pages instead of scrolling.
 */
import { expect, test, type Page } from '@playwright/test';
import { FIXED_NOW, HEALTH_CASES, entries } from './fixtures/data';
import { freezeTime, mockApi, mockHnThread, openList as openAllFeeds, seedSettings, setupApp } from './fixtures/mock-api';
import { KEYS } from '../src/lib/storage-keys';
import { DESKTOP, PHONE } from './viewports';
import { must } from './fixtures/must';

test.setTimeout(120_000);

const EINK = { theme: 'light', einkMode: true, readerToolbarHideDelay: 0, recentOfflineBooksLimit: 0 } as const;

interface Offender {
  selector: string;
  value: string;
}

/** Runs in the page: every element and pseudo-element that is actually shown, and what it computes. */
async function audit(page: Page) {
  return page.evaluate(() => {
    const name = (el: Element, pseudo = '') => {
      const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 3).join('.') : '';
      const id = el.getAttribute('data-testid');
      return `${el.tagName.toLowerCase()}${id ? `[${id}]` : ''}${cls ? `.${cls}` : ''}${pseudo}`;
    };
    const shown = (el: Element, pseudo: string) => {
      const style = getComputedStyle(el, pseudo || null);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
      if (pseudo) return style.content !== 'none' && style.content !== 'normal';
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    const shadows: Offender[] = [];
    const backdrops: Offender[] = [];
    for (const el of Array.from(document.querySelectorAll('*'))) {
      for (const pseudo of ['', '::before', '::after']) {
        if (!shown(el, pseudo)) continue;
        const s = getComputedStyle(el, pseudo || null);
        if (s.boxShadow && s.boxShadow !== 'none') shadows.push({ selector: name(el, pseudo), value: s.boxShadow });
        const backdrop = s.backdropFilter || (s as unknown as Record<string, string>).webkitBackdropFilter;
        if (backdrop && backdrop !== 'none') backdrops.push({ selector: name(el, pseudo), value: backdrop });
      }
    }
    const running = document.getAnimations().filter((a) => a.playState === 'running').map((a) => String((a as CSSAnimation).animationName ?? (a as CSSTransition).transitionProperty ?? a.id));
    return { shadows, backdrops, running };
  });
}

/** Settle, then check the page against what e-ink forbids. */
async function check(page: Page) {
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => Array.from(document.images).every((img) => img.complete));
  await page.mouse.move(5, 5);
  const result = await audit(page);
  const where = (list: Offender[]) => list.map((o) => `${o.selector} { ${o.value} }`).join('\n');
  expect(result.shadows.length, `box-shadow under e-ink:\n${where(result.shadows)}`).toBe(0);
  expect(result.backdrops.length, `backdrop-filter under e-ink:\n${where(result.backdrops)}`).toBe(0);
  expect(result.running, `running animations: ${result.running.join(', ')}`).toEqual([]);
}

const FIRST_STORY = 'City council approves waterfront plan';
const STORY_ID = '1000';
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
    { id: '1', created_at: '2026-03-13T11:00:00.000Z', author: 'roadtripper', text: '<p>The promenade, after twenty years of talk.</p>', points: null, parent_id: HN_ITEM, children: [] },
  ],
};

async function settleList(page: Page) {
  await expect(page.getByText(FIRST_STORY).first()).toBeVisible();
  await page.waitForLoadState('networkidle');
}

/** The story list (All feeds), with the first story carrying a Hacker News thread. The app starts on Today, so the rail's Feeds button is followed when the rail is there. */
async function openList(page: Page, settings: Record<string, unknown> = {}) {
  await setupApp(page, { ...EINK, ...settings });
  await page.route('**/v1/entries?*', (route) => {
    const status = new URL(route.request().url()).searchParams.get('status');
    const rows = entries
      .map((e) => (e.id === STORY_ID ? { ...e, comments_url: `https://news.ycombinator.com/item?id=${HN_ITEM}` } : e))
      .filter((e) => !status || e.status === status);
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ total: rows.length, entries: rows }) });
  });
  await mockHnThread(page, HN_THREAD);
  await page.goto('/');
  const all = page.getByTestId('rail').getByRole('button', { name: 'Feeds', exact: true });
  if (await all.waitFor({ timeout: 5_000 }).then(() => true, () => false)) await all.click();
  await settleList(page);
}

/** Today's edition on a desktop screen. The app starts on Today; when it starts on a list instead, the rail's Today button is followed. */
async function openEdition(page: Page) {
  await setupApp(page, EINK);
  await page.goto('/');
  const row = page.getByTestId('rail').getByRole('button', { name: 'Today', exact: true });
  if (await row.waitFor({ timeout: 5_000 }).then(() => true, () => false)) await row.click();
  await expect(page.getByTestId('edition-page')).toBeVisible();
  await page.waitForLoadState('networkidle');
}

async function openBooks(page: Page) {
  await setupApp(page, EINK);
  const recent = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [i + 1, new Date(FIXED_NOW.getTime() - ((i + 1) * 24 - 4) * 3_600_000).toISOString()]));
  await page.addInitScript(
    ([key, blob]) => localStorage.setItem(key, blob),
    [KEYS.books, JSON.stringify({ state: { bookMinutes: { 1: 220 }, recentBookActivity: recent }, version: 0 })],
  );
  await page.goto('/');
  await page.getByTestId('rail').getByRole('button', { name: 'Books', exact: true }).click();
  await expect(page.getByTestId('continue-card')).toBeVisible();
  await page.waitForLoadState('networkidle');
  await page.waitForFunction(() => Array.from(document.querySelectorAll('.bk-cover img')).every((img) => (img as HTMLImageElement).complete));
}

async function openFeeds(page: Page) {
  await setupApp(page, EINK, { feeds: { calls: [] } });
  await page.route('**/v1/discover', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([
        { url: 'https://quantamagazine.org/feed/', title: 'Quanta Magazine', type: 'rss', site_url: 'https://quantamagazine.org/', per_week: 5.2, latest: [{ title: 'The mathematician who counts knots', published_at: '2026-03-13T08:00:00.000Z' }] },
        { url: 'https://quantamagazine.org/physics/feed/', title: 'Quanta · Physics only', type: 'atom', site_url: 'https://quantamagazine.org/', per_week: 1.8, latest: [] },
      ]),
    }),
  );
  await page.goto('/');
  await openAllFeeds(page);
  await expect(page.locator('article.lh-row[data-entry-id]').first()).toBeVisible();
  await page.getByTestId('pane').getByRole('button', { name: 'Manage feeds', exact: true }).click();
  await expect(page.getByTestId('feeds-table')).toBeVisible();
}

async function openEmpty(page: Page) {
  await setupApp(page, EINK, { empty: true });
  const date = new Date(FIXED_NOW).toISOString().slice(0, 10);
  await page.addInitScript(([d]) => localStorage.setItem('lighthouse-read-today', JSON.stringify({ date: d, count: 42 })), [date]);
  await page.goto('/');
  await openAllFeeds(page);
  await expect(page.getByTestId('empty-caught-up')).toBeVisible();
}

test.describe('desktop', () => {
  test.use(DESKTOP);

  test('Today', async ({ page }) => {
    await openEdition(page);
    await check(page);
  });

  test('Today turns instantly and draws no shadow, blur, gradient or colour picture', async ({ page }) => {
    await openEdition(page);
    /** Runs in the page: what the edition stage computes. */
    const stage = () =>
      page.getByTestId('edition').evaluate((root) => {
        const forbidden: string[] = [];
        let pictures = 0;
        let grey = 0;
        for (const el of [root, ...Array.from(root.querySelectorAll('*'))]) {
          for (const pseudo of ['', '::before', '::after']) {
            const s = getComputedStyle(el, pseudo || null);
            const backdrop = s.backdropFilter || (s as unknown as Record<string, string>).webkitBackdropFilter;
            const name = `${el.tagName.toLowerCase()}.${String(el.className)}${pseudo}`;
            if (s.boxShadow && s.boxShadow !== 'none') forbidden.push(`${name} box-shadow ${s.boxShadow}`);
            if (backdrop && backdrop !== 'none') forbidden.push(`${name} backdrop-filter ${backdrop}`);
            if (s.backgroundImage.includes('gradient')) forbidden.push(`${name} background-image ${s.backgroundImage}`);
          }
          if (el.matches('.ed-page img, .ed-pic')) {
            pictures++;
            if (getComputedStyle(el).filter.includes('grayscale(1)')) grey++;
          }
        }
        return { forbidden, pictures, grey, running: root.getAnimations({ subtree: true }).length };
      });
    // The cover has a lead picture; a few turns visit other templates, and each page is held to the same rules.
    for (let i = 0; i < 4; i++) {
      const seen = await stage();
      expect(seen.forbidden, 'e-ink forbids these on Today').toEqual([]);
      expect(seen.running, 'running animations in the edition').toBe(0);
      expect(seen.grey, 'every page picture is grayscale').toBe(seen.pictures);
      await page.keyboard.press('ArrowRight');
      // The turn is instant: the next page is there with no animation to wait for.
      expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
    }
    // The section menu and the strip are on the same footing.
    await expect(page.getByTestId('edition-strip')).toBeVisible();
    await check(page);
  });

  test('Today keeps the desktop shell when the window narrows', async ({ page }) => {
    // setViewportSize resets window.screen on a touch machine, which would flip the shell to the phone's.
    await page.addInitScript(() => {
      Object.defineProperty(window.screen, 'width', { get: () => 1440 });
      Object.defineProperty(window.screen, 'height', { get: () => 920 });
    });
    await openEdition(page);
    await page.setViewportSize({ width: 720, height: 900 });
    await expect(page.getByTestId('edition-page')).toBeVisible();
    await check(page);
  });

  test('the list pages instead of scrolling, with the count in the bar', async ({ page }) => {
    await openList(page);
    const pager = page.getByTestId('eink-pager');
    await expect(pager).toBeVisible();
    const count = page.getByTestId('docked-bar').getByTestId('eink-page-count');
    await expect(count).toHaveText(/^1 \/ \d+$/);
    const pages = Number(must(await count.textContent()).split('/')[1]);
    expect(pages).toBeGreaterThan(1);
    // All feeds is a front page: the lead and the first time header sit on page 1, in e-ink's outlines, and the lead stays there.
    await expect(page.getByTestId('lead-block')).toBeVisible();
    await expect(page.locator('.lh-timegroup').first()).toBeVisible();
    await check(page);
    // The container does not scroll, and Next turns the page.
    expect(await page.locator('[data-paged="true"]').first().evaluate((el) => getComputedStyle(el).overflowY)).toBe('hidden');
    await pager.getByRole('button', { name: 'Next' }).click();
    await expect(count).toHaveText(`2 / ${pages}`);
    await expect(page.getByTestId('lead-block')).toHaveCount(0);
    await page.getByTestId('story-list').evaluate((el) => (el.querySelector('button, [tabindex]') as HTMLElement | null)?.focus());
    await page.keyboard.press('PageDown');
    await expect(count).toHaveText(`3 / ${pages}`);
    await page.keyboard.press('PageUp');
    await expect(count).toHaveText(`2 / ${pages}`);
    await check(page);
  });

  test('the list beside an open story: reader bar and reading panel', async ({ page }) => {
    await openList(page);
    await page.getByText(FIRST_STORY).first().click();
    await expect(page.locator('.lh-story-title')).toHaveText(/City council approves waterfront plan/);
    await check(page);
    await page.keyboard.press('i');
    await expect(page.getByTestId('side-panel')).toBeVisible();
    await check(page);
  });

  test('books: reading now, the library, the side panel and the EPUB reader', async ({ page }) => {
    await openBooks(page);
    await check(page);
    await page.getByTestId('pane').getByRole('button', { name: /^Library/ }).first().click();
    await expect(page.getByTestId('books-library')).toBeVisible();
    await page.waitForFunction(() => Array.from(document.querySelectorAll('.bk-cover img')).every((img) => (img as HTMLImageElement).complete));
    await check(page);
    await page.getByTestId('books-library').getByRole('button', { name: 'Book details' }).first().click({ force: true }); // a cover opens the reader; the info corner opens the panel
    await expect(page.getByTestId('book-panel')).toBeVisible();
    await check(page);
    await page.getByTestId('book-panel').getByRole('button', { name: 'Close' }).click();
    await page.getByTestId('pane').getByRole('button', { name: /^Reading now/ }).click();
    await page.getByTestId('continue-card').getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(page.getByTestId('reader-page')).toHaveText(/^\d+$/, { timeout: 20_000 });
    await page.waitForTimeout(400);
    await page.mouse.click(720, 400);
    await expect(page.getByRole('toolbar', { name: 'Book controls' })).toHaveAttribute('data-visible', 'true');
    await check(page);
    await page.getByTestId('reader-capsule').getByRole('button', { name: 'Contents' }).click();
    await expect(page.getByTestId('contents-card')).toBeVisible();
    await check(page);
  });

  test('settings: every section', async ({ page }) => {
    await setupApp(page, EINK);
    await page.goto('/');
    await settleList(page);
    // Settings is a section of the shell: its pane lists the sections, the stage shows one.
    await page.getByTestId('rail').getByRole('link', { name: 'Settings', exact: true }).click();
    const nav = page.getByRole('navigation', { name: 'Settings sections' });
    await expect(nav).toBeVisible();
    const sections = ['Account', 'Appearance', 'Reading', 'Speech', 'Feeds', 'Listen and Watch', 'Books', 'Storage', 'Server', 'People', 'Compass'];
    for (const section of sections) {
      await nav.getByRole('link', { name: section, exact: true }).click();
      await expect(page.getByTestId('settings-page').getByRole('heading', { name: section, level: 1 })).toBeVisible();
      await check(page);
    }
  });

  test('the search palette', async ({ page }) => {
    await setupApp(page, EINK);
    await page.goto('/');
    await settleList(page);
    await page.keyboard.press('ControlOrMeta+k');
    const palette = page.getByRole('dialog', { name: 'Search' });
    await expect(palette).toBeVisible();
    await page.keyboard.type('quiet');
    await expect(palette.locator('button.sp-r[data-row="entry"]')).toHaveCount(3);
    await check(page);
  });

  test('feeds: the table, the Subscribe dialog and a feed in the side panel', async ({ page }) => {
    await openFeeds(page);
    await page.locator(`[data-testid="feed-row"][data-feed-id="${HEALTH_CASES.failing}"]`).getByRole('checkbox').click();
    await check(page);
    await page.keyboard.press('Escape');
    await page.locator(`[data-testid="feed-row"][data-feed-id="${HEALTH_CASES.failing}"]`).click();
    await expect(page.getByTestId('feed-panel')).toBeVisible();
    await check(page);
    await page.getByTestId('bar-follow').click();
    const dialog = page.getByRole('dialog', { name: 'Add', exact: true });
    await dialog.getByLabel('Website or feed address').fill('quantamagazine.org');
    // A site with several feeds is a checklist.
    await expect(dialog.getByRole('checkbox')).toHaveCount(2);
    await check(page);
  });

  test('menus: the selection pill, the article menu and the toast', async ({ page }) => {
    await openList(page);
    // The first page holds Continue and the front page's lead with a row or two: the picks are on page 2 (as in menus.spec).
    await page.getByTestId('eink-pager').getByRole('button', { name: 'Next' }).click();
    await expect(page.locator('article.lh-row[data-entry-id]').nth(3)).toBeVisible();
    const rows = page.locator('article.lh-row[data-entry-id]');
    await rows.nth(0).click({ modifiers: ['ControlOrMeta'] });
    await rows.nth(3).click({ modifiers: ['Shift'] });
    await expect(page.getByTestId('selection-count')).toHaveText('4');
    await check(page);
    await page.keyboard.press('Escape');
    await rows.nth(1).click({ button: 'right', position: { x: 120, y: 30 } });
    await expect(page.getByRole('menu', { name: 'Article actions' })).toBeVisible();
    await check(page);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Mark all read' }).click();
    await expect(page.getByTestId('toast')).toContainText(/Marked \d+ stories read/);
    await check(page);
  });

  test('empty states', async ({ page }) => {
    await openEmpty(page);
    await check(page);
    await page.getByRole('button', { name: /^Read later/ }).first().click();
    await expect(page.getByTestId('empty-read-later')).toBeVisible();
    await check(page);
  });

  test('sign in', async ({ page }) => {
    await mockApi(page);
    await seedSettings(page, { theme: 'light', einkMode: true });
    await freezeTime(page);
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
    await check(page);
  });

  test('the paged full view, Today and the pane compute no shadow and no backdrop blur', async ({ page }) => {
    /** Runs in the page: every element and pseudo-element under the root that computes a box-shadow or a backdrop-filter. */
    const offenders = (testId: string) =>
      page.getByTestId(testId).first().evaluate((root) => {
        const found: string[] = [];
        for (const el of [root, ...Array.from(root.querySelectorAll('*'))]) {
          for (const pseudo of ['', '::before', '::after']) {
            const s = getComputedStyle(el, pseudo || null);
            const backdrop = s.backdropFilter || (s as unknown as Record<string, string>).webkitBackdropFilter;
            if (s.boxShadow && s.boxShadow !== 'none') found.push(`${el.tagName.toLowerCase()}.${String(el.className)}${pseudo} box-shadow ${s.boxShadow}`);
            if (backdrop && backdrop !== 'none') found.push(`${el.tagName.toLowerCase()}.${String(el.className)}${pseudo} backdrop-filter ${backdrop}`);
          }
        }
        return found;
      });
    await openEdition(page);
    // The pane is tucked on Today (it is not in the page); when it is shown it is held to the same rule.
    if ((await page.getByTestId('pane').count()) > 0) expect(await offenders('pane')).toEqual([]);
    expect(await offenders('edition')).toEqual([]);

    // E-ink opens a story in the paged full view: 1 opens the first story on the page.
    const frame = page.getByTestId('edition-page');
    for (let i = 0; i < 4; i++) {
      const template = await frame.getAttribute('data-template');
      if (template !== 'cover' && template !== 'opener') break;
      await page.keyboard.press('ArrowRight');
      await expect(frame).not.toHaveAttribute('data-template', must(template));
    }
    await page.keyboard.press('1');
    await expect(page.getByTestId('full-view')).toBeVisible();
    await expect(page.getByTestId('reader-page')).toContainText(/Pages? 1(–2)? of \d+/);
    expect(await offenders('full-view')).toEqual([]);
  });
});

test.describe('phone', () => {
  test.use(PHONE);

  test('Today', async ({ page }) => {
    await setupApp(page, EINK);
    await page.goto('/');
    await settleList(page);
    await check(page);
  });

  test('Feeds and Read later', async ({ page }) => {
    await setupApp(page, EINK);
    await page.goto('/');
    await settleList(page);
    const tab = (name: string) => page.getByRole('navigation', { name: 'Sections', exact: true }).getByRole('button', { name, exact: true });
    // The app may open on a feed's list under the Feeds tab: leave it for Today first, so Feeds shows its index.
    await tab('Today').click();
    await tab('Feeds').click();
    await expect(page.getByTestId('phone-feeds')).toBeVisible();
    await check(page);
    // Read later is a row of the Feeds screen.
    await page.getByTestId('phone-feeds').getByRole('button', { name: /^Read later/ }).click();
    await expect(page.getByRole('heading', { name: 'Read later', level: 1 })).toBeVisible();
    await check(page);
  });

  test('the reader and its actions sheet', async ({ page }) => {
    await openList(page);
    await page.getByText(FIRST_STORY).first().tap();
    await expect(page.getByTestId('reader-capsule')).toBeVisible();
    await page.waitForTimeout(500);
    await check(page);
    await page.getByTestId('reader-capsule').getByRole('button', { name: 'More' }).click();
    await expect(page.getByRole('dialog', { name: 'Story actions' })).toBeVisible();
    await check(page);
  });
});

test.describe('phone, signed out', () => {
  test.use(PHONE);

  test('sign in', async ({ page }) => {
    await mockApi(page);
    await seedSettings(page, { theme: 'light', einkMode: true });
    await freezeTime(page);
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
    await check(page);
  });
});
