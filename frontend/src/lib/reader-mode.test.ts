import { describe, expect, it } from 'vitest';
import { opensFullView, readerMode } from './reader-mode';
import type { OpenStories } from '@/stores/settings';

const opens: OpenStories[] = ['beside', 'full'];

describe('readerMode', () => {
  it.each(opens)('desktop %s, wide stage, light: pane and scroll for Beside, full pages for Full screen', (open) => {
    const m = readerMode({ open, phoneShell: false, narrowStage: false, eink: false, lifted: false });
    expect(m).toEqual(open === 'full' ? { surface: 'full', flow: 'pages' } : { surface: 'pane', flow: 'scroll' });
  });

  it.each(opens)('desktop %s, narrow stage: Beside covers the list', (open) => {
    const m = readerMode({ open, phoneShell: false, narrowStage: true, eink: false, lifted: false });
    expect(m).toEqual(open === 'full' ? { surface: 'full', flow: 'pages' } : { surface: 'over-list', flow: 'scroll' });
  });

  it.each(opens)('desktop %s, e-ink: full view in pages', (open) => {
    for (const narrowStage of [false, true]) {
      expect(readerMode({ open, phoneShell: false, narrowStage, eink: true, lifted: false }))
        .toEqual({ surface: 'full', flow: 'pages' });
    }
  });

  it.each(opens)('desktop %s, lifted: full view in pages', (open) => {
    expect(readerMode({ open, phoneShell: false, narrowStage: false, eink: false, lifted: true }))
      .toEqual({ surface: 'full', flow: 'pages' });
  });

  it.each(opens)('phone %s: phone surface, pages for Full screen or e-ink only', (open) => {
    expect(readerMode({ open, phoneShell: true, narrowStage: false, eink: false, lifted: false }))
      .toEqual({ surface: 'phone', flow: open === 'full' ? 'pages' : 'scroll' });
    expect(readerMode({ open, phoneShell: true, narrowStage: true, eink: true, lifted: true }))
      .toEqual({ surface: 'phone', flow: 'pages' });
  });
});

describe('opensFullView', () => {
  it.each(opens)('desktop %s: only Full screen, e-ink or a lifted story take the full slot', (open) => {
    expect(opensFullView({ open, eink: false, lifted: false, phoneShell: false })).toBe(open === 'full');
    expect(opensFullView({ open, eink: true, lifted: false, phoneShell: false })).toBe(true);
    expect(opensFullView({ open, eink: false, lifted: true, phoneShell: false })).toBe(true);
  });

  it('never on the phone shell', () => {
    expect(opensFullView({ open: 'full', eink: true, lifted: true, phoneShell: true })).toBe(false);
  });
});
