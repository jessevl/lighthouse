/**
 * Sign in and connect: Frameer's split AuthShell with the form beside the art at desktop and the form alone on a phone,
 * the status chip (host, online or offline), the change-server-address link, signing in with the fixture user, and a server that does not answer.
 * No seeded auth: the page starts signed out.
 */
import { expect, test, type Page } from '@playwright/test';
import { TEST_USER } from './fixtures/data';
import { freezeTime, mockApi, seedSettings } from './fixtures/mock-api';
import { KEYS } from '../src/lib/storage-keys';
import { forEachViewport } from './viewports';

/** A stand-in for a self-hosted server: it answers /health with CORS headers so the page's probe may read it. */
async function fakeServer(page: Page, host: string) {
  await page.route(`http://${host}/health`, (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"status":"ok"}' }),
  );
}

async function openSignedOut(page: Page, theme: 'light' | 'dark', server?: string) {
  await mockApi(page);
  await seedSettings(page, { theme });
  await freezeTime(page);
  if (server) {
    await fakeServer(page, new URL(server).host);
    await page.addInitScript(([key, url]) => localStorage.setItem(key, JSON.stringify({ serverUrl: url })), [KEYS.connection, server]);
  }
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
}

async function settle(page: Page) {
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
}

forEachViewport((vp) => {
  for (const theme of vp === 'desktop' ? (['light', 'dark'] as const) : (['light'] as const)) {
    test(`sign in, ${theme}, ${vp}`, { tag: '@visual' }, async ({ page }) => {
      await openSignedOut(page, theme, 'http://news.home.lan');
      await expect(page.getByTestId('server-status')).toHaveText('news.home.lan · online');
      await settle(page);
      await expect(page).toHaveScreenshot(`signin-${theme}-${vp}.png`);
    });
  }

  test(`the art shows only on wide screens, ${vp}`, async ({ page }) => {
    await openSignedOut(page, 'light');
    await expect(page.locator('[data-auth-art]')).toBeVisible({ visible: vp === 'desktop' });
  });
});

test('signing in with the fixture user lands on the home list', async ({ page }) => {
  await openSignedOut(page, 'light');
  await expect(page.getByTestId('server-status')).toContainText('· online');
  await page.getByLabel('Email address').fill(TEST_USER.email);
  await page.getByLabel('Password').fill(TEST_USER.password);
  await page.getByLabel('Password').press('Enter');
  await expect(page.getByText('City council approves waterfront plan').first()).toBeVisible();
  await expect(page).not.toHaveURL(/\/login/);
});

test('a wrong password says so plainly and signs nobody in', async ({ page }) => {
  await openSignedOut(page, 'light');
  await page.getByLabel('Email address').fill(TEST_USER.email);
  await page.getByLabel('Password').fill('not-the-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toContainText("That e-mail and password didn't work.");
  expect(await page.evaluate((key) => localStorage.getItem(key), KEYS.authToken)).toBeNull();
});

test('signing in keeps the token and never the password', async ({ page }) => {
  await openSignedOut(page, 'light');
  await page.getByLabel('Email address').fill(TEST_USER.email);
  await page.getByLabel('Password').fill(TEST_USER.password);
  await page.getByLabel('Password').press('Enter');
  await expect(page).not.toHaveURL(/\/login/);
  const stored = await page.evaluate(([auth, token]) => ({ auth: localStorage.getItem(auth) ?? '', token: localStorage.getItem(token) ?? '' }), [KEYS.auth, KEYS.authToken]);
  expect(stored.token).not.toBe('');
  expect(stored.auth).not.toContain(TEST_USER.password);
  expect(stored.auth).not.toContain('"password"');
});

test('a bad server shows the chip as offline and is never stored', async ({ page }) => {
  await openSignedOut(page, 'light');
  // The harness answers /health on every host, so make this one unreachable.
  await page.route('http://nope.invalid/**', (route) => route.abort('connectionrefused'));
  await page.getByRole('button', { name: 'Change server address' }).click();
  const input = page.getByLabel('Server address');
  await input.fill('http://nope.invalid');
  await input.press('Enter');

  await expect(page.getByTestId('server-status')).toHaveText('nope.invalid · offline');
  await expect(page.getByRole('alert')).toContainText("Can't reach nope.invalid");
  expect(await page.evaluate((key) => localStorage.getItem(key), KEYS.connection)).toBeNull();

  // Signing in against it fails with plain copy and still stores nothing.
  await input.press('Escape');
  await page.getByLabel('Email address').fill(TEST_USER.email);
  await page.getByLabel('Password').fill(TEST_USER.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toContainText("Can't reach nope.invalid.");
  expect(await page.evaluate((key) => localStorage.getItem(key), KEYS.connection)).toBeNull();
});

test('Escape leaves the server unchanged', async ({ page }) => {
  await openSignedOut(page, 'light');
  await page.getByRole('button', { name: 'Change server address' }).click();
  await page.getByLabel('Server address').fill('http://elsewhere.lan');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('server-status')).toContainText('· online');
});
