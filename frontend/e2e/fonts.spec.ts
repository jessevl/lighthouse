/** The self-hosted UI fonts load and are applied to the chrome. */
import { expect, test } from '@playwright/test';
import { openList, setupApp } from './fixtures/mock-api';

test('Geist loads and styles the interface', async ({ page }) => {
  await setupApp(page, { theme: 'light' });
  await page.goto('/');
  await openList(page);
  await expect(page.getByText('City council approves waterfront plan').first()).toBeVisible();
  await page.evaluate(() => document.fonts.ready);

  const state = await page.evaluate(async () => {
    await document.fonts.load('600 15px "Geist Variable"');
    await document.fonts.load('400 13px "Geist Mono Variable"');
    return {
      sans: document.fonts.check('600 15px "Geist Variable"'),
      mono: document.fonts.check('400 13px "Geist Mono Variable"'),
      body: getComputedStyle(document.documentElement).fontFamily,
      loaded: [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family),
    };
  });

  expect(state.sans).toBe(true);
  expect(state.mono).toBe(true);
  expect(state.body).toContain('Geist');
  expect(state.loaded.some((f) => f.includes('Geist Variable'))).toBe(true);
});

test('Literata, the reading face, is bundled with the whole alphabet', async ({ page }) => {
  await setupApp(page, { theme: 'light' });
  await page.goto('/');
  await openList(page);
  const loaded = await page.evaluate(async () => {
    const faces = await document.fonts.load('400 18px Literata', 'Hamburgefonstiv');
    return { faces: faces.length, check: document.fonts.check('400 18px Literata', 'Hamburgefonstiv') };
  });
  // The basic Latin file, not only Latin Extended (which holds "A" and the accents and nothing else of the alphabet).
  expect(loaded.faces).toBeGreaterThan(0);
  expect(loaded.check).toBe(true);
});
