/**
 * Today's pages: in the dev gallery every template, drawn at the size of the window, never scrolls and never cuts a headline.
 * Geometry only, no screenshots. The gallery is dev-only, so this spec runs against the dev server the config starts beside the build (DEV_BASE_URL).
 * On touch machines the screen is pinned so a narrow window keeps the desktop shell, as in widths.spec.ts.
 */
import { expect, test, type Page } from '@playwright/test';
import { DEV_BASE_URL } from './dev-server';

test.use({ baseURL: DEV_BASE_URL });

interface Offender {
  where: string;
  what: string;
}

async function measure(page: Page): Promise<{ pages: number; templates: string[]; offenders: Offender[] }> {
  return page.evaluate(() => {
    const offenders: { where: string; what: string }[] = [];
    const templates = new Set<string>();
    const roots = [...document.querySelectorAll<HTMLElement>('[data-testid="edition-page"]')];
    roots.forEach((root, i) => {
      const t = root.getAttribute('data-template') ?? 'none';
      templates.add(t);
      const where = `#${i} ${t} ${root.getAttribute('data-grid')}`;
      if (root.scrollHeight > root.clientHeight) offenders.push({ where, what: `page scrollHeight ${root.scrollHeight} > ${root.clientHeight}` });
      if (root.scrollWidth > root.clientWidth) offenders.push({ where, what: `page scrollWidth ${root.scrollWidth} > ${root.clientWidth}` });
      root.querySelectorAll<HTMLElement>('.ed-hl').forEach((hl) => {
        if (hl.scrollHeight > hl.clientHeight + 1) offenders.push({ where, what: `headline clipped (${hl.scrollHeight} > ${hl.clientHeight}): ${hl.textContent}` });
      });
      root.querySelectorAll<HTMLElement>('[data-slot]').forEach((slot) => {
        if (slot.scrollHeight > slot.clientHeight + 1) offenders.push({ where, what: `slot overflows (${slot.scrollHeight} > ${slot.clientHeight}): ${slot.textContent?.slice(0, 40)}` });
      });
    });
    return { pages: roots.length, templates: [...templates], offenders };
  });
}

const SIZES = [
  { name: '1440x900', width: 1440, height: 900, screen: { width: 1920, height: 1080 }, templates: ['cover', 'opener', 'briefing'] },
  { name: '820x1180', width: 820, height: 1180, screen: { width: 1920, height: 1080 }, templates: ['cover', 'opener', 'briefing'] },
  // The phone has a front page and lists only.
  { name: '390x844', width: 390, height: 844, screen: { width: 390, height: 844 }, templates: ['cover', 'briefing'] },
  { name: '320x568', width: 320, height: 568, screen: { width: 320, height: 568 }, templates: ['cover', 'briefing'] },
] as const;

for (const size of SIZES) {
  test.describe(size.name, () => {
    test.use({ viewport: { width: size.width, height: size.height }, screen: size.screen });

    test(`every template fits the page at ${size.name}`, async ({ page }) => {
      await page.goto('/dev/icons?edition=fit');
      await expect(page.locator('[data-testid="edition-page"]').first()).toBeVisible({ timeout: 30_000 }); // a cold dev server optimises first
      await page.evaluate(() => document.fonts.ready);
      const result = await measure(page);
      expect(result.pages).toBeGreaterThanOrEqual(8);
      expect(result.templates).toEqual(expect.arrayContaining([...size.templates]));
      expect(result.offenders).toEqual([]);
    });
  });
}

test.describe('reference grids', () => {
  test.use({ viewport: { width: 1440, height: 900 }, screen: { width: 1920, height: 1080 } });

  test('every template fits at 7x6, 6x4, 4x6 and 2x5, with and without pictures', async ({ page }) => {
    await page.goto('/dev/icons?edition');
    await expect(page.locator('[data-testid="edition-page"]').first()).toBeVisible({ timeout: 30_000 }); // a cold dev server optimises first
    await page.evaluate(() => document.fonts.ready);
    const grids = await page.evaluate(() => [...new Set([...document.querySelectorAll('[data-testid="edition-page"]')].map((r) => r.getAttribute('data-grid')))]);
    expect(grids.sort()).toEqual(['2x5', '4x6', '6x4', '7x6']);
    expect((await measure(page)).offenders).toEqual([]);
    await page.getByLabel('Pictures').uncheck();
    expect((await measure(page)).offenders).toEqual([]);
  });
});
