import { describe, expect, it } from 'vitest';
import { resolveReaderTheme } from './reader-surface';

const base = { lightTheme: 'sepia', darkTheme: 'slate' } as const;

describe('resolveReaderTheme', () => {
  it('follows the app mode', () => {
    expect(resolveReaderTheme({ ...base, einkMode: false, appIsDark: false })).toBe('sepia');
    expect(resolveReaderTheme({ ...base, einkMode: false, appIsDark: true })).toBe('slate');
  });

  it('forces the e-ink pages under e-ink', () => {
    expect(resolveReaderTheme({ ...base, einkMode: true, appIsDark: false })).toBe('eink');
    expect(resolveReaderTheme({ ...base, einkMode: true, appIsDark: true })).toBe('eink-dark');
  });

  it('lets the person pick the black e-ink page, and drops it outside e-ink', () => {
    const picked = { lightTheme: 'eink-dark', darkTheme: 'dark' } as const;
    expect(resolveReaderTheme({ ...picked, einkMode: true, appIsDark: false })).toBe('eink-dark');
    expect(resolveReaderTheme({ ...picked, einkMode: false, appIsDark: false })).toBe('light');
  });
});
