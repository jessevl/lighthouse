/**
 * @file playwright.config.ts
 * @description Playwright config: serves the app on a dedicated port (a production build, or the dev server with E2E_DEV=1),
 * plus a dev server for the dev-only gallery one port up (e2e/dev-server.ts); the API is mocked per test
 * (e2e/fixtures/mock-api.ts), so no backend is needed. Chromium only, service workers blocked.
 * Screenshot tests (@visual) run only in the container: scripts/e2e-visual.sh, `make e2e-visual`.
 * Modelled on Drift's frontend/playwright.config.ts.
 */
import { defineConfig, devices } from '@playwright/test';
import { DEV_PORT, FRONTEND_PORT } from './e2e/dev-server';

// A dedicated port keeps the harness apart from a running `npm run dev` (port 3000).
const port = FRONTEND_PORT;

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: process.env.CI ? 'github' : 'list',

  // One baseline set, made in the Playwright Docker image (scripts/e2e-visual.sh): no {platform}, because no other platform makes baselines.
  snapshotPathTemplate: '{testDir}/__screenshots__/{testFilePath}/{arg}{ext}',

  // Tests that call toHaveScreenshot carry the @visual tag and run only where PW_VISUAL=1 (the script sets it in the container),
  // so a host run never compares pixels rasterised by the wrong OS.
  grepInvert: process.env.PW_VISUAL ? undefined : /@visual/,

  expect: {
    toHaveScreenshot: { maxDiffPixels: 200, animations: 'disabled' },
  },

  use: {
    baseURL: `http://localhost:${port}`,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    serviceWorkers: 'block',
    locale: 'en-US',
    timezoneId: 'UTC',
  },

  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],

  webServer: [
    {
      // A production build serves faster and steadier than the on-demand dev server once many workers load it.
      // E2E_DEV=1 uses the dev server instead (faster to start while iterating on one spec).
      command: process.env.E2E_DEV
        ? `npx vite --port ${port} --strictPort`
        : `npx vite build --logLevel warn && npx vite preview --port ${port} --strictPort`,
      url: `http://localhost:${port}`,
      reuseExistingServer: false,
      timeout: 240_000,
    },
    // The dev-only gallery (/dev/icons) that edition-pages.spec measures is not in a production build: a dev server
    // beside it serves that spec (e2e/dev-server.ts). With E2E_DEV=1 the main server is already one.
    ...(process.env.E2E_DEV
      ? []
      : [{ command: `npx vite --port ${DEV_PORT} --strictPort`, url: `http://localhost:${DEV_PORT}`, reuseExistingServer: false, timeout: 240_000 }]),
  ],
});
