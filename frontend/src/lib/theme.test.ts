import { describe, expect, it } from 'vitest';
import {
  applyChoice,
  resolveThemeClasses,
  setFollowSystem,
  themeChoice,
  type ThemeState,
} from './theme';

describe('resolveThemeClasses', () => {
  const cases: [string, ThemeState, boolean, { dark: boolean; eink: boolean }][] = [
    ['light', { theme: 'light', einkMode: false }, true, { dark: false, eink: false }],
    ['dark', { theme: 'dark', einkMode: false }, false, { dark: true, eink: false }],
    ['system + OS dark', { theme: 'system', einkMode: false }, true, { dark: true, eink: false }],
    ['system + OS light', { theme: 'system', einkMode: false }, false, { dark: false, eink: false }],
    ['eink + light', { theme: 'light', einkMode: true }, true, { dark: false, eink: true }],
    ['eink + system + OS dark', { theme: 'system', einkMode: true }, true, { dark: false, eink: true }],
    ['eink + dark', { theme: 'dark', einkMode: true }, false, { dark: true, eink: true }],
  ];
  it.each(cases)('%s', (_name, state, os, expected) => {
    expect(resolveThemeClasses(state, os)).toEqual(expected);
  });
});

describe('themeChoice', () => {
  it('maps state to a single choice', () => {
    expect(themeChoice({ theme: 'light', einkMode: false })).toBe('light');
    expect(themeChoice({ theme: 'dark', einkMode: false })).toBe('dark');
    expect(themeChoice({ theme: 'system', einkMode: false }, true)).toBe('dark');
    expect(themeChoice({ theme: 'system', einkMode: false }, false)).toBe('light');
    expect(themeChoice({ theme: 'dark', einkMode: true })).toBe('eink');
  });
});

describe('applyChoice', () => {
  it('e-ink only sets einkMode and leaves theme alone', () => {
    expect(applyChoice('eink')).toEqual({ einkMode: true });
  });
  it('light/dark clear einkMode and set theme', () => {
    expect(applyChoice('dark')).toEqual({ einkMode: false, theme: 'dark' });
    expect(applyChoice('light')).toEqual({ einkMode: false, theme: 'light' });
  });
  it('turns follow-system off: picking light or dark is explicit', () => {
    expect(applyChoice('light')).toEqual({ einkMode: false, theme: 'light' });
    expect(applyChoice('dark')).toEqual({ einkMode: false, theme: 'dark' });
  });
});

describe('setFollowSystem', () => {
  it('on sets theme to system', () => {
    expect(setFollowSystem(true, { theme: 'dark', einkMode: false }, false)).toEqual({ theme: 'system' });
  });
  it('off pins the currently resolved light/dark', () => {
    expect(setFollowSystem(false, { theme: 'system', einkMode: false }, true)).toEqual({ theme: 'dark' });
    expect(setFollowSystem(false, { theme: 'system', einkMode: false }, false)).toEqual({ theme: 'light' });
    expect(setFollowSystem(false, { theme: 'dark', einkMode: false }, false)).toEqual({ theme: 'dark' });
  });
});
