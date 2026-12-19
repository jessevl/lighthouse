/**
 * Books: the pane's rows, status and authors, Reading now (Continue reading and
 * the count pills), the library, the book side panel, and the EPUB reader's capsule, Contents card and selection menu.
 * The reader specs check that the column choice is remembered, a narrow screen
 * falls back to one column without forgetting it, and page turns stay after reopening the book. Every book's file is e2e/fixtures/tiny.epub.
 * Screenshots: Reading now at desktop in light, dark and e-ink and at phone in light, the library grid, the side panel, the reader with
 * its capsule in light and e-ink, and the Contents card.
 */
import { expect, test, type Page } from '@playwright/test';
import { setupApp } from './fixtures/mock-api';
import { DESKTOP, PHONE } from './viewports';
import { FIXED_NOW } from './fixtures/data';
import { KEYS } from '../src/lib/storage-keys';
import { must } from './fixtures/must';

const THEMES = {
  light: { theme: 'light' },
  dark: { theme: 'dark' },
  eink: { theme: 'light', einkMode: true },
} as const;

/** Seed what the library needs to say "2 h 10 min left": the book's whole reading time, which the reader learns on its first open. */
async function seedBooks(page: Page) {
  // One book read on each of the last eight days: a streak of 8.
  const recentBookActivity = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [i + 1, new Date(FIXED_NOW.getTime() - ((i + 1) * 24 - 4) * 3_600_000).toISOString()]));
  await page.addInitScript(
    ([key, blob]) => localStorage.setItem(key, blob),
    [KEYS.books, JSON.stringify({ state: { bookMinutes: { 1: 220 }, recentBookActivity }, version: 0 })],
  );
}

async function openBooks(page: Page, theme: keyof typeof THEMES, extra: Record<string, unknown> = {}) {
  await setupApp(page, { ...THEMES[theme], ...extra });
  await seedBooks(page);
  await page.goto('/');
  const viewport = page.viewportSize();
  if (viewport && viewport.width < 700) {
    await page.getByRole('button', { name: 'Books', exact: true }).click();
  } else {
    await page.getByTestId('rail').getByRole('button', { name: 'Books', exact: true }).click();
  }
  await expect(page.getByTestId('books-view')).toBeVisible();
  await expect(page.getByTestId('continue-card')).toBeVisible();
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
  // The covers load through blob URLs: wait for them. A lazy cover that is not drawn never loads (the phone shelf keeps one row of three).
  await page.waitForFunction(() => Array.from(document.querySelectorAll('.bk-cover img')).every((img) => (img as HTMLImageElement).complete || img.getClientRects().length === 0));
  await page.mouse.move(700, 900);
}

const pane = (page: Page) => page.getByTestId('pane');

test.describe('desktop library', () => {
  test.use(DESKTOP);

  for (const theme of ['light', 'dark', 'eink'] as const) {
    // Dark is not shot: the library's own look differs only in light and e-ink.
    test(`Reading now: pane rows, Continue reading and the count pills, ${theme}`, { tag: theme === 'dark' ? undefined : '@visual' }, async ({ page }) => {
      await openBooks(page, theme);
      // The pane: four rows, then Library status rows and authors.
      await expect(pane(page).getByRole('button', { name: /^Reading now/ })).toHaveAttribute('aria-current', 'page');
      await expect(pane(page).getByRole('button', { name: /^Reading now/ })).toContainText('3');
      await expect(pane(page).getByRole('button', { name: /^Library/ }).first()).toContainText('8');
      for (const name of ['Highlights', 'On this device', 'Not started', 'Finished']) {
        await expect(pane(page).getByRole('button', { name: new RegExp(`^${name}`) })).toBeVisible();
      }
      await expect(pane(page).getByRole('button', { name: /^Mila Venn/ })).toContainText('3');
      await expect(pane(page).getByRole('button', { name: /^Ilse Brandt/ })).toContainText('2');

      // The warm card: cover, chapter, time left, progress, Continue and Contents, and the other open books beside it.
      const card = page.getByTestId('continue-card');
      await expect(card).toContainText('The Quiet Engine');
      await expect(card).toContainText('Mila Venn · Night Shift · 2 h 10 min left in the book');
      await expect(card.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '41');
      await expect(card.getByRole('button', { name: 'Continue', exact: true })).toBeVisible();
      await expect(card.getByRole('button', { name: 'Contents' })).toBeVisible();
      await expect(card.locator('.bk-thumb[title="Salt and Signal"]')).toContainText('12%');
      await expect(card.locator('.bk-thumb[title="Tidewater"]')).toContainText('78%');

      // The counts are four pills (the week card opens from its pill), and the bar's Upload EPUB.
      const stats = page.getByTestId('books-stats');
      await expect(stats.getByTestId('reading-week-card')).toHaveCount(0);
      await stats.getByRole('button', { name: /^This week/ }).click();
      await expect(stats.getByTestId('reading-week-card')).toBeVisible();
      await stats.getByRole('button', { name: /^This week/ }).click();
      await expect(page.getByTestId('reading-desk')).toBeVisible();
      await expect(stats).toContainText('1 of 12');
      await expect(stats).toContainText('8');
      await expect(page.getByTestId('docked-bar').getByRole('button', { name: 'Upload EPUB' })).toBeVisible();
      await expect(page.getByTestId('books-bar-note')).toHaveText('3 books open');
      if (theme !== 'dark') await expect(page).toHaveScreenshot(`reading-now-${theme}-desktop.png`, { maxDiffPixels: 800 });
    });
  }

  test('the pane picks the view: Library, a status, an author, On this device', { tag: '@visual' }, async ({ page }) => {
    await openBooks(page, 'light');
    await pane(page).getByRole('button', { name: /^Library/ }).first().click();
    const grid = page.getByTestId('books-library');
    await expect(grid).toBeVisible();
    await expect(grid.getByRole('button', { name: /^The Quiet Engine/ })).toBeVisible();
    await expect(page.getByTestId('docked-bar').getByRole('searchbox', { name: 'Search the library' })).toBeVisible();
    await expect(page.getByTestId('books-bar-note')).toHaveText('8 books');
    await page.waitForFunction(() => Array.from(document.querySelectorAll('.bk-cover img')).every((img) => (img as HTMLImageElement).complete));
    await page.mouse.move(700, 900);
    await expect(page).toHaveScreenshot('library-light-desktop.png', { maxDiffPixels: 800 });

    await pane(page).getByRole('button', { name: /^Reading/ }).nth(1).click();
    await expect(pane(page).getByRole('button', { name: /^Reading/ }).nth(1)).toHaveAttribute('aria-current', 'page');
    await expect(page.getByTestId('books-bar-note')).toHaveText('3 of 8 books');

    await pane(page).getByRole('button', { name: /^Mila Venn/ }).click();
    await expect(grid.locator('h3, button').filter({ hasText: 'Night Ferries' }).first()).toBeVisible();
    await expect(page.getByTestId('books-bar-note')).toHaveText('3 of 8 books');

    // Search narrows the library; the pane's choice is cleared with the chip.
    await pane(page).getByRole('button', { name: /^Library/ }).first().click();
    await page.getByRole('searchbox', { name: 'Search the library' }).fill('tide');
    await expect(page.getByTestId('books-bar-note')).toHaveText('1 of 8 books');
    await page.getByRole('searchbox', { name: 'Search the library' }).fill('');

    await pane(page).getByRole('button', { name: /^On this device/ }).click();
    await expect(page.getByTestId('empty-books-filter')).toContainText('Nothing is saved on this device yet.');
  });

  test('the info corner opens the book side panel, with details, Save offline and Read', { tag: '@visual' }, async ({ page }) => {
    await openBooks(page, 'light');
    await page.getByRole('button', { name: 'Details for Tidewater' }).first().click({ force: true });
    const panel = page.getByTestId('book-panel');
    await expect(panel).toBeVisible();
    await expect(panel.getByRole('heading', { name: 'Tidewater' })).toBeVisible();
    await expect(panel).toContainText('Teo Marsh');
    await expect(panel).toContainText('78%');
    await expect(panel).toContainText('Added');
    await expect(panel).toContainText('Size');
    await expect(panel.getByRole('button', { name: 'Read' })).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Save offline' })).toBeVisible();
    await expect(panel).toContainText('Nothing highlighted yet');
    await page.mouse.move(700, 900);
    await expect(page).toHaveScreenshot('panel-light-desktop.png', { maxDiffPixels: 800 });

    // Save offline really saves, and the button turns into Remove offline.
    await panel.getByRole('button', { name: 'Save offline' }).click();
    await expect(panel.getByRole('button', { name: 'Remove offline' })).toBeVisible();
    await expect(pane(page).getByRole('button', { name: /^On this device/ })).toContainText('1');
    await panel.getByRole('button', { name: 'Remove offline' }).click();
    await expect(panel.getByRole('button', { name: 'Save offline' })).toBeVisible();

    await panel.getByRole('button', { name: 'Close' }).click();
    await expect(page.getByTestId('book-panel')).toHaveCount(0);
  });

  test('the yearly goal edits in place', async ({ page }) => {
    await openBooks(page, 'light');
    await page.getByTestId('goal-tile').click();
    await page.getByLabel('Books per year').fill('20');
    await page.getByLabel('Books per year').press('Enter');
    await expect(page.getByTestId('goal-tile')).toContainText('1 of 20');
  });
});

test.describe('phone library', () => {
  test.use(PHONE);

  test('Reading now keeps a small Reading | Library segment where the pane is not there yet', { tag: '@visual' }, async ({ page }) => {
    await openBooks(page, 'light');
    await expect(page.getByRole('group', { name: 'Books views' })).toBeVisible();
    await expect(page.getByTestId('continue-card')).toContainText('The Quiet Engine');
    await expect(page).toHaveScreenshot('reading-now-light-phone.png', { maxDiffPixels: 800 });
    await page.getByRole('group', { name: 'Books views' }).getByRole('button', { name: 'Library' }).click();
    await expect(page.getByTestId('books-library')).toBeVisible();
  });
});

test.describe('EPUB reader', () => {
  test.use({ viewport: { width: 1280, height: 800 }, screen: { width: 1280, height: 800 } });

  const progressOf = (page: Page) =>
    page.evaluate((key) => {
      const state = JSON.parse(localStorage.getItem(key) || '{}').state ?? {};
      return state.progressCache?.[1] ?? null;
    }, KEYS.books) as Promise<{ cfi: string; percentage: number } | null>;

  /** Open The Quiet Engine from Continue and wait until the book is laid out and page numbers exist. */
  async function openReader(page: Page, theme: keyof typeof THEMES = 'light', extra: Record<string, unknown> = {}) {
    await openBooks(page, theme, { readerToolbarHideDelay: 0, recentOfflineBooksLimit: 0, ...extra });
    await page.getByTestId('continue-card').getByRole('button', { name: 'Continue', exact: true }).click();
    // E-ink starts with the capsule hidden; the others show it.
    if (theme === 'eink') await expect(page.getByTestId('reader-capsule')).toBeAttached();
    else await expect(page.getByRole('toolbar', { name: 'Book controls' })).toBeVisible();
    await waitForPages(page);
  }

  async function waitForPages(page: Page) {
    await expect(page.getByTestId('reader-page')).toHaveText(/^\d+$/, { timeout: 20_000 });
    await page.waitForTimeout(400);
  }

  const epubFrame = async (page: Page) => {
    const handle = await page.locator('.epub-container iframe').first().elementHandle();
    const frame = await handle?.contentFrame();
    if (!frame) throw new Error('the book iframe is not there');
    return frame;
  };

  const bodyColumnWidth = async (page: Page) => {
    const frame = await epubFrame(page);
    return frame.evaluate(() => parseFloat(getComputedStyle(document.body).columnWidth));
  };

  /** Choose two columns the way a reader does: the layout starts on two at this width, so leave it and come back. */
  const chooseTwoColumns = async (page: Page) => {
    await page.getByRole('button', { name: 'Reading settings' }).click();
    await page.getByRole('button', { name: 'One', exact: true }).click();
    await page.waitForTimeout(700);
    await page.getByRole('button', { name: 'Two', exact: true }).click();
    await page.waitForTimeout(700);
  };

  const closePanel = async (page: Page) => {
    await page.getByRole('button', { name: 'Reading settings' }).click();
    await page.waitForTimeout(400);
  };

  test('(a) the column choice is remembered across closing and reopening the book', async ({ page }) => {
    await openReader(page);
    await chooseTwoColumns(page);
    await closePanel(page);
    expect(await page.evaluate((key) => localStorage.getItem(key), KEYS.epubSpreadChosen)).toBe('1');
    expect(JSON.parse((await page.evaluate((key) => localStorage.getItem(key), KEYS.epubTypography)) ?? '{}').columnCount).toBe(2);
    // A spread: each column is about half the window.
    expect(await bodyColumnWidth(page)).toBeLessThan(700);

    await page.getByRole('button', { name: 'Close reader' }).click();
    await expect(page.getByTestId('books-view')).toBeVisible();
    await page.getByTestId('continue-card').getByRole('button', { name: 'Continue', exact: true }).click();
    await waitForPages(page);
    expect(await bodyColumnWidth(page)).toBeLessThan(700);
    expect(await page.evaluate((key) => localStorage.getItem(key), KEYS.epubSpreadChosen)).toBe('1');
  });

  test('(b) a narrow screen falls back to one column and says so, without forgetting two; widening brings the spread back', async ({ page }) => {
    await openReader(page);
    await chooseTwoColumns(page);
    await closePanel(page);
    expect(await bodyColumnWidth(page)).toBeLessThan(700);

    await page.setViewportSize({ width: 540, height: 800 });
    await page.waitForTimeout(1200);
    await page.getByRole('button', { name: 'Reading settings' }).click();
    await expect(page.getByText('This screen is too narrow for two columns.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Two', exact: true })).toHaveCount(0);
    expect(await bodyColumnWidth(page)).toBeGreaterThan(400);
    // The choice is still two in storage.
    expect(JSON.parse((await page.evaluate((key) => localStorage.getItem(key), KEYS.epubTypography)) ?? '{}').columnCount).toBe(2);
    expect(await page.evaluate((key) => localStorage.getItem(key), KEYS.epubSpreadChosen)).toBe('1');
    await closePanel(page);

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(1200);
    await expect.poll(() => bodyColumnWidth(page)).toBeLessThan(700);
    expect(JSON.parse((await page.evaluate((key) => localStorage.getItem(key), KEYS.epubTypography)) ?? '{}').columnCount).toBe(2);
  });

  test('(c) page turns do not revert: twenty turns, close, reopen, and the book is on the last page', async ({ page }) => {
    test.setTimeout(120_000);
    await openReader(page);
    const label = page.getByTestId('reader-page');
    const startPage = Number(await label.textContent());
    const percentages: number[] = [];
    let previousCfi = (await progressOf(page))?.cfi ?? '';
    for (let turn = 0; turn < 20; turn += 1) {
      // Each turn is a relocation: the saved position moves to a new place (the page label counts locations, which a spread can straddle).
      // A press that lands while the reader is still settling the last turn is ignored by design, so a reader presses again.
      await expect(async () => {
        await page.keyboard.press('ArrowRight');
        await expect.poll(async () => (await progressOf(page))?.cfi ?? previousCfi, { timeout: 2_500 }).not.toBe(previousCfi);
      }).toPass({ timeout: 12_000 });
      const saved = await progressOf(page);
      previousCfi = saved?.cfi ?? '';
      percentages.push(saved?.percentage ?? 0);
    }
    const previous = Number(await label.textContent());
    expect(previous).toBeGreaterThan(startPage + 10);
    // Forward, never back.
    percentages.forEach((value, i) => {
      if (i > 0) expect(value).toBeGreaterThanOrEqual(percentages[i - 1]);
    });
    expect(must(percentages.at(-1))).toBeGreaterThan(percentages[0]);
    // Let the debounced sync and any late reflow settle, then take what was saved.
    await page.waitForTimeout(2000);
    const saved = await progressOf(page);
    expect(saved?.percentage).toBe(percentages.at(-1));
    expect(Number(await label.textContent())).toBe(previous);

    await page.getByRole('button', { name: 'Close reader' }).click();
    await expect(page.getByTestId('books-view')).toBeVisible();
    await page.getByTestId('continue-card').getByRole('button', { name: 'Continue', exact: true }).click();
    await waitForPages(page);
    await page.waitForTimeout(2500);
    expect(Number(await label.textContent())).toBe(previous);
    const reopened = await progressOf(page);
    expect(reopened?.cfi).toBe(saved?.cfi);
    expect(reopened?.percentage).toBe(saved?.percentage);
  });

  test('the capsule holds the controls in order', async ({ page }) => {
    await openReader(page, 'light');
    const capsule = page.getByTestId('reader-capsule');
    const names = await capsule.getByRole('button').evaluateAll((els) => els.map((el) => el.getAttribute('aria-label') ?? el.textContent?.trim()));
    expect(names).toEqual(['Close reader', 'Search in this book', 'Bookmark this page', 'Contents', 'Reading settings', 'Save for offline reading', 'More']);
    await expect(capsule).toContainText('The Quiet Engine');
    await expect(capsule).toContainText('Night Shift');
  });

  test('the capsule fades after the delay set in Settings and a tap in the middle brings it back', async ({ page }) => {
    await openReader(page, 'light', { readerToolbarHideDelay: 1 });
    const capsule = page.getByTestId('reader-capsule');
    await expect(capsule).toHaveAttribute('data-visible', 'false', { timeout: 6_000 });
    await expect(page.getByTestId('reader-progress')).toHaveAttribute('data-visible', 'false');
    await page.mouse.click(640, 400);
    await expect(capsule).toHaveAttribute('data-visible', 'true');
    await expect(page.getByTestId('reader-progress')).toHaveAttribute('data-visible', 'true');
  });

  test('Contents is a floating card: chapters read, the current one marked, and a chapter opens', { tag: '@visual' }, async ({ page }) => {
    await openReader(page);
    await page.getByTestId('reader-capsule').getByRole('button', { name: 'Contents' }).click();
    const card = page.getByTestId('contents-card');
    await expect(card).toBeVisible();
    await expect(card.getByRole('button')).toHaveCount(10);
    // The book is in chapter 5, "Night Shift": four are behind it.
    await expect(card.getByRole('button', { name: /5 · Night Shift/ })).toHaveAttribute('aria-current', 'location');
    await expect(card.locator('.ch[data-state="done"]')).toHaveCount(4);
    await expect(card).toContainText('Mila Venn');
    await page.mouse.move(900, 780);
    await expect(page).toHaveScreenshot('contents-light-desktop.png', { maxDiffPixels: 1500 });

    await card.getByRole('button', { name: /7 · Dead Reckoning/ }).click();
    await expect(page.getByTestId('contents-card')).toHaveCount(0);
    await expect(page.getByRole('toolbar', { name: 'Book controls' })).toContainText('Dead Reckoning');
  });

  test('the progress line has a tick for every chapter after the first', async ({ page }) => {
    await openReader(page);
    await expect(page.getByTestId('reader-progress').locator('.tick')).toHaveCount(9);
    await expect(page.getByTestId('reader-progress')).toContainText('min left');
  });

  test('(d) selecting text offers six colours and Copy; a colour makes a highlight that shows in Contents and the side panel', async ({ page }) => {
    // Opens the EPUB, then drives three surfaces: more than the default 30s when the machine is busy with the other workers.
    test.setTimeout(90_000);
    await openReader(page);
    const frame = await epubFrame(page);
    const frameBox = await page.locator('.epub-container iframe').first().boundingBox();
    // Select the first forty characters of the paragraph under a point in the left page.
    const picked = await frame.evaluate(
      ([x, y]) => {
        const el = document.elementFromPoint(x, y)?.closest('p');
        const text = el?.firstChild;
        if (!el || !text || text.nodeType !== Node.TEXT_NODE) return null;
        const range = document.createRange();
        range.setStart(text, 0);
        range.setEnd(text, 40);
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
        return range.toString();
      },
      [200 - (frameBox?.x ?? 0), 300 - (frameBox?.y ?? 0)],
    );
    expect(picked).toBeTruthy();

    const menu = page.getByTestId('selection-menu');
    await expect(menu).toBeVisible({ timeout: 5_000 });
    await expect(menu.getByRole('button')).toHaveCount(9);
    // Docked in the capsule's place, clear of the page text; a seven-word selection says why Look up is out.
    await expect(menu).toHaveAttribute('data-dock', 'top');
    const menuBox = must(await menu.boundingBox());
    expect(menuBox.y + menuBox.height).toBeLessThan(66);
    await expect(menu.getByTestId('lookup-button')).toHaveAttribute('aria-disabled', 'true');
    await expect(menu.getByTestId('lookup-button')).toHaveAttribute('title', /up to 3 words/);
    for (const hue of ['yellow', 'green', 'blue', 'pink', 'orange', 'purple']) {
      await expect(menu.getByRole('button', { name: `Highlight ${hue}` })).toBeVisible();
    }
    await expect(menu.getByRole('button', { name: 'Add note' })).toBeVisible();
    await expect(menu.getByRole('button', { name: 'Copy' })).toBeVisible();

    const [request] = await Promise.all([
      page.waitForRequest((r) => r.method() === 'POST' && /\/books\/1\/highlights$/.test(r.url())),
      menu.getByRole('button', { name: 'Highlight green' }).click(),
    ]);
    expect(request.postDataJSON()).toMatchObject({ color: 'green', text: must(picked).replace(/\s+/g, ' ').trim() });
    // The selection is cleared after acting; the menu stays on the new highlight so a note can follow.
    await expect(page.getByTestId('selection-menu')).toHaveAttribute('data-mode', 'hl');
    expect(await frame.evaluate(() => window.getSelection()?.toString() ?? '')).toBe('');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('selection-menu')).toHaveCount(0);

    // This chapter's highlights sit under the current chapter in Contents.
    await page.getByTestId('reader-capsule').getByRole('button', { name: 'Contents' }).click();
    const inContents = page.getByTestId('contents-card').getByTestId('contents-highlight');
    await expect(inContents).toHaveCount(1);
    await expect(inContents).toContainText(must(picked).replace(/\s+/g, ' ').trim().slice(0, 30));
    await expect(inContents).toHaveAttribute('data-hue', 'green');
    await page.getByTestId('reader-capsule').getByRole('button', { name: 'Contents' }).click();

    // And in the book's side panel after closing the reader.
    await page.getByRole('button', { name: 'Close reader' }).click();
    await expect(page.getByTestId('books-view')).toBeVisible();
    // A cover opens the reader; its info corner (shown while the pointer rests on the cover) opens the panel.
    const details = page.getByTestId('books-view').getByRole('button', { name: 'Book details: The Quiet Engine' }).first();
    await details.hover({ force: true });
    await details.click();
    const inPanel = page.getByTestId('book-panel').getByTestId('book-highlight');
    await expect(inPanel).toHaveCount(1);
    await expect(inPanel).toContainText(must(picked).replace(/\s+/g, ' ').trim().slice(0, 30));
    await expect(inPanel).toHaveAttribute('data-hue', 'green');
    await expect(pane(page).getByRole('button', { name: /^Highlights/ })).toContainText('1');
  });

  test('search lists every match with its chapter and lights the one you go to; B bookmarks the page', async ({ page }) => {
    test.setTimeout(90_000);
    await openReader(page);
    await page.keyboard.press('/');
    const card = page.getByTestId('search-card');
    await expect(card).toBeVisible();
    await card.getByRole('searchbox').fill('ledger');
    const hits = card.getByTestId('search-hit');
    await expect(hits.first()).toBeVisible({ timeout: 20_000 });
    await expect(hits.first().locator('mark')).toHaveText(/ledger/i);
    await expect(card.getByRole('status')).toContainText(/\d+\+? matches/);
    await card.getByRole('searchbox').press('Enter');
    await expect(hits.first()).toHaveAttribute('aria-current', 'location');
    await expect(page.locator('g.ep-hit')).toHaveCount(1, { timeout: 10_000 });
    await card.getByRole('searchbox').press('Escape');
    await expect(card).toHaveCount(0);

    // B marks the page; the ribbon shows and Contents lists it.
    await page.keyboard.press('b');
    await expect(page.getByTestId('bookmark-ribbon')).toBeVisible();
    await page.getByTestId('reader-capsule').getByRole('button', { name: 'Contents' }).click();
    await page.getByTestId('bookmarks-tab').click();
    await expect(page.getByTestId('bookmark')).toHaveCount(1);
    await page.getByTestId('bookmarks-list').getByRole('button', { name: /^Remove bookmark/ }).click();
    await expect(page.getByTestId('bookmark')).toHaveCount(0);
  });

  test('Lights out fills the screen with the night picture and closes the book after the lamp goes out', async ({ page }) => {
    await openReader(page, 'light', { lightsOutTime: '08:00' });
    const dialog = page.getByTestId('lights-out');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('heading')).toContainText('Lights out.');
    await expect(dialog.locator('canvas')).toBeVisible();
    await dialog.getByRole('button', { name: 'Close the book' }).click();
    await expect(dialog.getByRole('heading')).toHaveText('Goodnight.');
    await expect(page.getByTestId('books-view')).toBeVisible();
  });

  for (const theme of ['light', 'eink'] as const) {
    test(`the reader with its capsule, ${theme}`, { tag: '@visual' }, async ({ page }) => {
      await openReader(page, theme);
      if (theme === 'eink') await page.mouse.click(640, 400);
      await expect(page.getByRole('toolbar', { name: 'Book controls' })).toHaveAttribute('data-visible', 'true');
      await page.mouse.move(640, 780);
      await expect(page).toHaveScreenshot(`reader-${theme}-desktop.png`, { maxDiffPixels: 1500 });
    });
  }
});
