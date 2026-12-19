/**
 * @file viewports.ts
 * @description The two viewports every visual spec runs at. The phone preset emulates a touch device:
 * frameer's useMobileDetection keys off the user agent and the screen size, so a narrow viewport alone keeps the desktop shell (it then lays out as Narrow).
 */
import { devices, test, type PlaywrightTestOptions } from '@playwright/test';

type ViewportOptions = Partial<
  Pick<PlaywrightTestOptions, 'viewport' | 'isMobile' | 'hasTouch' | 'deviceScaleFactor' | 'userAgent' | 'screen'>
>;

export const DESKTOP: ViewportOptions = { viewport: { width: 1440, height: 920 }, screen: { width: 1440, height: 920 } };
export const PHONE: ViewportOptions = {
  viewport: { width: 390, height: 844 },
  screen: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  deviceScaleFactor: 1,
  userAgent: devices['Pixel 7'].userAgent,
};

/** Window widths of the stage layouts. The desktop shell serves all but 390; only 390 uses the phone preset. */
export const WIDTHS = [1440, 1180, 1024, 820, 390] as const;

export const VIEWPORTS = [
  { name: 'desktop', options: DESKTOP },
  { name: 'phone', options: PHONE },
] as const;

export const THEMES = ['light', 'dark', 'eink'] as const;
export type ThemeName = (typeof THEMES)[number];

/** Runs `body` once per viewport, each in its own describe block so the emulation options apply. */
export function forEachViewport(body: (name: (typeof VIEWPORTS)[number]['name']) => void) {
  for (const vp of VIEWPORTS) {
    test.describe(vp.name, () => {
      test.use(vp.options);
      body(vp.name);
    });
  }
}
