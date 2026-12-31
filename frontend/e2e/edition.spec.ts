/**
 * Today is the edition: it binds on the first open, shows the cover, turns pages, jumps sections, opens a story in the full-screen reader and returns to the same page, ends with a tally, and never scrolls.
 * Behaviour and attributes only, no screenshots. The screen is pinned to a desktop so narrowing the window keeps the desktop shell.
 */
import { expect, test, type Page } from '@playwright/test';
import { setupApp } from './fixtures/mock-api';
import { PHONE } from './viewports';
import { must } from './fixtures/must';

const pane = (page: Page) => page.getByTestId('pane');
const edition = (page: Page) => page.getByTestId('edition');
const frame = (page: Page) => page.getByTestId('edition-page');
const pagenum = (page: Page) => page.getByTestId('edition-pagenum');

/** The app starts on Today, so opening `/` is enough. `via: 'rail'` also presses the rail's Today button, which selects Today again. */
async function openToday(page: Page, options: Parameters<typeof setupApp>[2] = {}, via: 'pane' | 'rail' = 'pane') {
  await setupApp(page, { theme: 'light', readerToolbarHideDelay: 0 }, options);
  await page.goto('/');
  await expect(edition(page)).toBeVisible({ timeout: 20_000 });
  if (via === 'rail') {
    await page.getByTestId('rail').getByRole('button', { name: 'Today', exact: true }).click();
  }
  await expect(edition(page)).toBeVisible();
  await expect(frame(page)).toBeVisible();
}

/** Turns past the cover and an Opener to a page of stories, whose first story opens with 1 or j. */
async function toStoryPage(page: Page) {
  for (let i = 0; i < 4; i++) {
    const template = await frame(page).getAttribute('data-template');
    if (template !== 'cover' && template !== 'opener') return;
    await page.keyboard.press('ArrowRight');
    await expect(frame(page)).not.toHaveAttribute('data-template', must(template));
  }
}

/** No page of the edition scrolls: the stage, the page box and the page have nothing past their edge, and neither has the window. */
async function expectNoScroll(page: Page) {
  const overflow = await page.evaluate(() => {
    const measure = (el: Element | null) => (el ? el.scrollHeight - el.clientHeight : 0);
    return {
      root: measure(document.querySelector('[data-testid="edition"]')),
      box: measure(document.querySelector('[data-testid="edition-pagebox"]')),
      page: measure(document.querySelector('[data-testid="edition-page"]')) + measure(document.querySelector('[data-testid="edition-end"]')),
      window: document.documentElement.scrollHeight - window.innerHeight,
    };
  });
  expect(overflow.root).toBeLessThanOrEqual(1);
  expect(overflow.box).toBeLessThanOrEqual(1);
  expect(overflow.page).toBeLessThanOrEqual(1);
  expect(overflow.window).toBeLessThanOrEqual(1);
}

test.describe('desktop 1440', () => {
  test.use({ viewport: { width: 1440, height: 920 }, screen: { width: 1920, height: 1080 } });
  test.setTimeout(120_000);

  test('Today has no sidebar; the Feeds pane reads All feeds, Read later and has no Starred row', async ({ page }) => {
    await setupApp(page, { theme: 'light' });
    await page.goto('/');
    // The app starts on Today, which has no pane: no show-sidebar button, no float. The rail's Feeds button leads to the pane.
    await expect(edition(page)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('desktop-shell')).toHaveAttribute('data-pane', 'tucked');
    await expect(page.getByTestId('rail-show-pane')).toHaveCount(0);
    await expect(page.getByTestId('floating-pane')).toHaveCount(0);
    await expect(page.getByTestId('rail').getByRole('button', { name: 'Today', exact: true })).toHaveAttribute('aria-current', 'page');
    await page.getByTestId('rail').getByRole('button', { name: 'Feeds', exact: true }).click();
    const rows = pane(page).locator('[data-pane-link]');
    await expect(rows.nth(0)).toContainText('All feeds');
    await expect(rows.nth(1)).toContainText('Read later');
    await expect(pane(page).getByRole('button', { name: /^Today/ })).toHaveCount(0);
    await expect(pane(page).getByRole('button', { name: /^Starred/ })).toHaveCount(0);
    await expect(pane(page).getByRole('button', { name: /^Unread/ })).toHaveCount(0);

    // The Today button's title says when the edition was bound.
    const today = page.getByTestId('rail').getByRole('button', { name: 'Today', exact: true });
    await today.click();
    await expect(edition(page)).toBeVisible({ timeout: 20_000 });
    await expect(today).toHaveAttribute('title', /Bound at \d\d:\d\d · \d+ pages?/);
  });

  test('binds on the first open, turns, jumps, opens a story, returns and ends', async ({ page }) => {
    const entryCalls: { entry_ids: string[]; status: string }[] = [];
    await openToday(page, { entryCalls });

    // The cover: the first page, with the edition's own bar and a strip, and no docked bar.
    await expect(frame(page)).toHaveAttribute('data-template', 'cover');
    await expect(page.getByTestId('edition-bar')).toBeVisible();
    await expect(page.getByTestId('docked-bar')).toHaveCount(0);
    await expect(page.getByTestId('edition-strip')).toBeVisible();
    await expect(pagenum(page)).toHaveText(/^1 \/ \d+$/);
    const total = Number((await pagenum(page).innerText()).split('/')[1]);
    expect(total).toBeGreaterThan(3);
    // The cover's tiles are the sections: one per section, as buttons.
    const tiles = frame(page).locator('[data-section-id]');
    expect(await tiles.count()).toBeGreaterThanOrEqual(2);
    await expectNoScroll(page);

    // Turning with the arrows, and never a PUT.
    await page.keyboard.press('ArrowRight');
    await expect(pagenum(page)).toHaveText(`2 / ${total}`);
    await page.keyboard.press('ArrowLeft');
    await expect(pagenum(page)).toHaveText(`1 / ${total}`);
    await page.getByRole('button', { name: 'Next page' }).click();
    await expect(pagenum(page)).toHaveText(`2 / ${total}`);
    expect(entryCalls).toHaveLength(0);

    // ] moves to the next section; the section pill shows "n/N"; a map button jumps back.
    await page.keyboard.press('Home');
    await expect(pagenum(page)).toHaveText(`1 / ${total}`);
    await page.keyboard.press(']');
    const current = page.locator('[data-testid="edition-chip"][aria-current]');
    await expect(current).toHaveCount(1);
    await expect(page.getByTestId('edition-section-menu')).toContainText(/\d+\/\d+/);
    const first = await current.getAttribute('data-section');
    await page.keyboard.press(']');
    await expect(current).not.toHaveAttribute('data-section', must(first));
    await page.locator('[data-testid="edition-chip"][data-section="cover"]').click();
    await expect(frame(page)).toHaveAttribute('data-template', 'cover');
    // A cover tile jumps to its section too.
    await tiles.first().click();
    await expect(pagenum(page)).not.toHaveText(`1 / ${total}`);
    expect(entryCalls).toHaveLength(0);

    // 1 opens the first story on the page in the full-screen reader; Esc brings back the same page.
    await page.keyboard.press('Home');
    await page.keyboard.press(']');
    await toStoryPage(page);
    const where = await pagenum(page).innerText();
    const firstStory = frame(page).locator('[data-slot][data-n="1"]');
    const storyId = await firstStory.getAttribute('data-story-id');
    await page.keyboard.press('1');
    await expect(page.getByTestId('full-view')).toBeVisible();
    await expect.poll(() => entryCalls.length).toBe(1);
    expect(entryCalls[0]).toMatchObject({ status: 'read', entry_ids: [storyId] });
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('full-view')).toHaveCount(0);
    await expect(pagenum(page)).toHaveText(where);
    await expect(frame(page).locator(`[data-story-id="${storyId}"]`).first()).toHaveAttribute('data-read', 'true');

    // The end: a tally, and Mark the other N read sends one PUT with those ids.
    await page.keyboard.press('End');
    const end = page.getByTestId('edition-end');
    await expect(end).toBeVisible();
    await expect(page.getByTestId('edition-tally')).toContainText('you read 1');
    await expectNoScroll(page);
    const mark = page.getByTestId('edition-mark-rest');
    await expect(page.getByTestId('reading-week-card')).toBeVisible();
    await expect(mark).toHaveText(/Mark the other \d+ read/);
    const n = Number(must((await mark.innerText()).match(/\d+/))[0]);
    await mark.click();
    await expect.poll(() => entryCalls.length).toBe(2);
    expect(entryCalls[1].status).toBe('read');
    expect(entryCalls[1].entry_ids).toHaveLength(n);
    expect(entryCalls[1].entry_ids).not.toContain(storyId);
    await expect(page.getByText(/Undo/).first()).toBeVisible();
  });

  test('a read story stays on its page, and an earlier issue can be read and left', async ({ page }) => {
    // Two earlier issues on the server (today's stories under older dates).
    await openToday(page, { today: { pastIssues: ['2020-03-13', '2020-03-12'] } });
    await page.keyboard.press(']');
    await toStoryPage(page);
    const where = await pagenum(page).innerText();
    const story = frame(page).locator('[data-slot][data-n="1"]');
    const storyId = await story.getAttribute('data-story-id');
    await page.keyboard.press('1');
    await expect(page.getByTestId('full-view')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('full-view')).toHaveCount(0);
    // Still on its page, with the Read chip, and not a page lost.
    await expect(pagenum(page)).toHaveText(where);
    const same = frame(page).locator(`[data-story-id="${storyId}"]`).first();
    await expect(same).toHaveAttribute('data-read', 'true');
    await expect(same.locator('.ed-read')).toHaveText('Read');

    await page.getByTestId('edition-issues').click();
    const items = page.getByTestId('edition-issue');
    await expect(items).toHaveCount(3);
    await expect(items.nth(0)).toContainText('Today');
    await expect(items.nth(1)).toHaveAttribute('data-date', '2020-03-13');
    await expect(items.nth(1)).toContainText(/[0-9]+ stories/);
    await items.nth(1).click();
    await expect(page.getByTestId('edition-bar')).toContainText('Friday 13 March · past issue');
    await expect(page.getByTestId('edition-pill')).toHaveCount(0);
    await expect(frame(page)).toHaveAttribute('data-template', 'cover');
    await page.getByTestId('edition-back-today').click();
    await expect(page.getByTestId('edition-back-today')).toHaveCount(0);
    await expect(page.getByTestId('edition-bar')).toContainText('bound at');
    await expect(pagenum(page)).toHaveText(where);
    await expect(frame(page).locator(`[data-story-id="${storyId}"]`).first()).toHaveAttribute('data-read', 'true');
  });

  test('a new edition can be made on top of the daily one, and the Issues menu lists both with times', async ({ page }) => {
    await openToday(page);
    await expect(page.getByTestId('edition-bar')).toContainText('bound at');
    await page.getByTestId('edition-issues').click();
    await expect(page.getByTestId('edition-issue')).toHaveCount(1);
    await expect(page.getByTestId('edition-new')).toBeVisible();
    await expect(page.getByTestId('edition-new')).toContainText('From your');
    await page.getByTestId('edition-new').click();

    // The stage shows the new edition's cover.
    await expect(frame(page)).toHaveAttribute('data-template', 'cover');
    await expect(pagenum(page)).toHaveText(/^1 \//);
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('lighthouse-today') as string).binding.manual)).toBe(true);

    await page.getByTestId('edition-issues').click();
    const items = page.getByTestId('edition-issue');
    await expect(items).toHaveCount(2);
    await expect(items.nth(0)).toContainText('Today');
    await expect(items.nth(0)).toContainText(/ · \d\d:\d\d/);
    await expect(items.nth(1)).toContainText(/ · \d\d:\d\d/);
    const dates = await items.evaluateAll((els) => els.map((e) => e.getAttribute('data-date')));
    const ids = await items.evaluateAll((els) => els.map((e) => e.getAttribute('data-issue')));
    expect(dates[0]).toBe(dates[1]);
    expect(ids[0]).not.toBe(ids[1]);
  });

  test('a reload keeps the same edition, and j goes on in the edition order', async ({ page }) => {
    await openToday(page);
    const titles = await frame(page).locator('[data-section-id]').evaluateAll((els) => els.map((e) => e.getAttribute('data-section-id')));
    const before = await page.evaluate(() => localStorage.getItem('lighthouse-today'));
    expect(before).toBeTruthy();
    await page.keyboard.press(']');
    await expect(pagenum(page)).not.toHaveText(/^1 \//);
    await toStoryPage(page);
    const where = await pagenum(page).innerText();
    await page.waitForTimeout(300);

    await page.reload();
    await expect(frame(page)).toBeVisible({ timeout: 20_000 });
    const after = await page.evaluate(() => localStorage.getItem('lighthouse-today'));
    const ids = (raw: string | null) => (JSON.parse(must(raw)).binding.sections as { storyIds: number[] }[]).flatMap((s) => s.storyIds);
    expect(ids(after)).toEqual(ids(before));
    expect(titles.length).toBeGreaterThan(0);
    await expect(pagenum(page)).toHaveText(where);

    // j opens the first story on the page; j again moves to the next story in Today's order.
    await page.keyboard.press('j');
    await expect(page.getByTestId('full-view')).toBeVisible();
    const title = page.locator('.lh-story-title');
    await expect(title).toBeVisible();
    const one = await title.innerText();
    await page.keyboard.press('j');
    await expect(title).not.toHaveText(one);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('full-view')).toHaveCount(0);
    await expect(frame(page)).toBeVisible();
  });

  test('[ toggles the pane everywhere but on Today, which has no pane and where it moves between sections', async ({ page }) => {
    await setupApp(page, { theme: 'light' });
    await page.goto('/');
    await expect(edition(page)).toBeVisible({ timeout: 20_000 });
    // On Today there is no pane to toggle; the rail's Feeds button leads to All feeds, where the pane toggles.
    await page.getByTestId('rail').getByRole('button', { name: 'Feeds', exact: true }).click();
    await expect(page.getByText('City council approves waterfront plan').first()).toBeVisible({ timeout: 20_000 });
    const shell = page.getByTestId('desktop-shell');
    await expect(shell).toHaveAttribute('data-pane', 'docked');
    await page.keyboard.press('[');
    await expect(shell).toHaveAttribute('data-pane', 'tucked');
    await page.keyboard.press('[');
    await expect(shell).toHaveAttribute('data-pane', 'docked');

    await page.getByTestId('rail').getByRole('button', { name: 'Today', exact: true }).click();
    await expect(frame(page)).toBeVisible();
    await page.keyboard.press(']');
    await expect(page.locator('[data-testid="edition-chip"][aria-current]')).not.toHaveAttribute('data-section', 'cover');
    await page.keyboard.press('[');
    await expect(shell).toHaveAttribute('data-pane', 'tucked');
    await expect(page.locator('[data-testid="edition-chip"][aria-current]')).toHaveAttribute('data-section', 'cover');
    // The chord does nothing on Today: there is no pane to show.
    await page.keyboard.press('Control+\\');
    await expect(page.getByTestId('floating-pane')).toHaveCount(0);
    await expect(shell).toHaveAttribute('data-pane', 'tucked');
  });

  test('new stories wait behind a pill and are added as a last section', async ({ page }) => {
    await openToday(page, { newSince: 3 });
    const pill = page.getByTestId('edition-pill');
    await expect(pill).toHaveText(/^3 new$/);
    // Let the first reflows settle (the stage is still sizing when the app starts straight on Today), then add them.
    await page.waitForTimeout(600);
    await pill.click();
    await expect(page.locator('[data-testid="edition-chip"][aria-current]')).toContainText('Since this morning');
    await expect(pill).toHaveCount(0);
  });

  test('Continue sits on top of All feeds, and Today has no time groups or lead', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('lighthouse-story-progress', JSON.stringify([{ id: '1000', fraction: 0.4, updatedAt: Date.now(), title: 'Started story', feedId: 1, feedTitle: 'Feed', readingTime: 8 }]));
    });
    await setupApp(page, { theme: 'light' });
    await page.goto('/');
    await expect(edition(page)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('continue-row')).toHaveCount(0);
    // The front page's time groups and lead belong to Feeds, not to Today's edition.
    await expect(page.getByTestId('lead-block')).toHaveCount(0);
    await expect(page.locator('.lh-timegroup')).toHaveCount(0);
    await page.getByTestId('rail').getByRole('button', { name: 'Feeds', exact: true }).click();
    await expect(page.getByTestId('story-list')).toBeVisible();
    await expect(page.getByTestId('continue-row')).toBeVisible();
    // Continue comes first, above the lead.
    await expect(page.locator('.lh-list-top > :first-child')).toHaveAttribute('data-testid', 'continue-row');
    await expect(page.getByTestId('lead-block')).toBeVisible();
  });

  test('no page scrolls at 1440', async ({ page }) => {
    await openToday(page);
    const total = Number((await pagenum(page).innerText()).split('/')[1]);
    for (let i = 0; i < total; i++) {
      await expectNoScroll(page);
      await page.keyboard.press('ArrowRight');
    }
  });
});

test.describe('desktop 1024 and 820', () => {
  test.setTimeout(120_000);
  for (const width of [1024, 820]) {
    test.describe(`${width}`, () => {
      test.use({ viewport: { width, height: 760 }, screen: { width: 1920, height: 1080 } });
      test(`the bar keeps the section pill and nothing scrolls at ${width}`, async ({ page }) => {
        await openToday(page, {}, 'rail');
        if (width === 820) {
          await expect(page.getByTestId('edition-section-menu')).toBeVisible();
          await page.getByTestId('edition-section-menu').click();
          const menu = page.getByRole('menu', { name: 'Sections' });
          await expect(menu).toBeVisible();
          await menu.getByRole('menuitemradio').nth(1).click();
          await expect(page.getByTestId('edition-section-menu')).not.toContainText('Cover');
        }
        const total = Number((await pagenum(page).innerText()).split('/')[1]);
        for (let i = 0; i < total; i++) {
          await expectNoScroll(page);
          await page.keyboard.press('ArrowRight');
        }
      });
    });
  }
});

test.describe('phone', () => {
  test.use(PHONE);
  test.setTimeout(120_000);

  test('the Today tab shows the cover with Contents and the page number under it, and nothing scrolls', async ({ page }) => {
    await setupApp(page, { theme: 'light' });
    await page.goto('/');
    const tabs = page.getByTestId('phone-tabs');
    await expect(tabs).toBeVisible({ timeout: 20_000 });
    // The phone starts on the Today tab; its header has the date.
    await expect(edition(page)).toBeVisible();
    await expect(frame(page)).toBeVisible();
    await expect(frame(page)).toHaveAttribute('data-template', 'cover');
    await expect(page.getByTestId('phone-header').getByTestId('edition-date')).toHaveText(/^[A-Z][a-z]+day [0-9]+ [A-Z][a-z]+$/);
    // The desktop's bar and foot line are not here.
    for (const id of ['edition-bar', 'edition-strip', 'edition-map', 'edition-chip', 'edition-week-pill']) await expect(page.getByTestId(id)).toHaveCount(0);
    await expect(pagenum(page)).toHaveText(/^1 of [0-9]+$/);
    await page.getByTestId('edition-section-menu').click();
    const sheet = page.getByTestId('edition-section-sheet');
    await expect(sheet).toBeVisible();
    const section = sheet.getByRole('button').nth(1);
    const name = await section.locator('.lb').innerText();
    await section.click();
    await expect(sheet).toHaveCount(0);
    await expect(frame(page)).toHaveAttribute('data-template', 'opener');
    await expect(frame(page)).toContainText(name);
    await expectNoScroll(page);
  });

  test('the next page button walks to the last page, and nothing scrolls or is cut on the way', async ({ page }) => {
    await setupApp(page, { theme: 'light' });
    await page.goto('/');
    await expect(frame(page)).toBeVisible({ timeout: 20_000 });
    const total = Number((await pagenum(page).innerText()).split(' of ')[1]);
    for (let i = 1; i < total; i++) {
      await expectNoScroll(page);
      // Every story ends above the foot row.
      const foot = must(await page.getByTestId('edition-foot').boundingBox());
      for (const story of await page.getByTestId('edition-page').locator('[data-slot]').all()) {
        const box = must(await story.boundingBox());
        expect(box.y + box.height).toBeLessThanOrEqual(foot.y + 1);
      }
      await page.getByRole('button', { name: /Next page$/ }).click();
      await expect(pagenum(page)).toHaveText(`${i + 1} of ${total}`);
    }
    await expect(page.getByTestId('edition-end')).toBeVisible();
    await expect(page.getByTestId('reading-week-card')).toHaveCount(0);
    await page.getByRole('button', { name: 'Back to the front page' }).click();
    await expect(pagenum(page)).toHaveText(`1 of ${total}`);
  });

  test('unfolding the phone lays the pages out in more columns, or brings the desktop shell from 768 px, and folding goes back', async ({ page }) => {
    await setupApp(page, { theme: 'light' });
    await page.goto('/');
    await expect(frame(page)).toHaveAttribute('data-grid', /^2x/, { timeout: 20_000 });
    await page.setViewportSize({ width: 750, height: 832 });
    await expect(frame(page)).toHaveAttribute('data-grid', /^4x/);
    await expect(page.getByTestId('phone-tabs')).toBeVisible();
    await expectNoScroll(page);
    await page.setViewportSize({ width: 841, height: 701 });
    await expect(page.getByTestId('desktop-shell')).toBeVisible();
    await expect(page.getByTestId('edition-bar')).toBeVisible();
    await expect(frame(page)).toHaveAttribute('data-grid', /^[45]x/);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByTestId('phone-tabs')).toBeVisible();
    await expect(frame(page)).toHaveAttribute('data-grid', /^2x/);
  });

  test('More makes a new edition, and Contents opens the past editions', async ({ page }) => {
    await setupApp(page, { theme: 'light' });
    await page.goto('/');
    await expect(frame(page)).toBeVisible({ timeout: 20_000 });
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'View actions' }).getByRole('button', { name: /^New edition now/ })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'View actions' })).toHaveCount(0);
    await page.getByTestId('edition-section-menu').click();
    await page.getByRole('button', { name: 'Past editions' }).click();
    await expect(page.getByTestId('edition-issues-sheet').getByTestId('edition-issue').first()).toBeVisible();
    await expect(page.getByTestId('edition-section-sheet')).toHaveCount(0);
  });
});
