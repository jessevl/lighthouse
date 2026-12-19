/**
 * @file dev-server.ts
 * @description The harness' ports: the app on E2E_FRONTEND_PORT (4317 by default), and the dev server that serves the dev-only gallery
 * (/dev/icons) on E2E_DEV_PORT, one above it by default. With E2E_DEV=1 the app itself runs on a dev server, so the gallery is there.
 * Used by: playwright.config.ts, edition-pages.spec.ts.
 */
export const FRONTEND_PORT = process.env.E2E_FRONTEND_PORT ?? '4317';
export const DEV_PORT = process.env.E2E_DEV_PORT ?? String(Number(FRONTEND_PORT) + 1);
/** Where the dev-only routes are served. */
export const DEV_BASE_URL = `http://localhost:${process.env.E2E_DEV ? FRONTEND_PORT : DEV_PORT}`;
