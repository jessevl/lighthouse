import { describe, expect, it } from 'vitest';
import {
  FALLBACK_CPS,
  currentSectionIndex,
  elapsedSeconds,
  extractHeadings,
  formatClock,
  locate,
  measuredCps,
  passageSeconds,
  prepareTextForTTS,
  sectionsFor,
  silentWav,
  splitTextIntoPassages,
  MAX_PASSAGE_CHARS,
  RAMP_CHARS,
  totalSeconds,
  wavDuration,
} from './listen-passages';

const PASSAGES = ['a'.repeat(160), 'b'.repeat(320), 'c'.repeat(80)];

describe('passage time', () => {
  it('estimates unrendered passages from the fallback rate, and from the measured rate once there is one', () => {
    expect(passageSeconds(PASSAGES, {})).toEqual([160 / FALLBACK_CPS, 320 / FALLBACK_CPS, 80 / FALLBACK_CPS]);
    // the first passage took 5 s for 160 characters: 32 characters a second
    expect(measuredCps(PASSAGES, { 0: 5 })).toBe(32);
    expect(passageSeconds(PASSAGES, { 0: 5 })).toEqual([5, 10, 2.5]);
    expect(totalSeconds(PASSAGES, { 0: 5 })).toBe(17.5);
  });

  it('adds the offset inside the current passage to the passages before it', () => {
    const d = { 0: 5, 1: 10 };
    expect(elapsedSeconds(PASSAGES, d, 0, 2)).toBe(2);
    expect(elapsedSeconds(PASSAGES, d, 1, 4)).toBe(9);
    expect(elapsedSeconds(PASSAGES, d, 2, 100)).toBe(17.5); // clamped to the passage
  });

  it('maps a time back to a passage and an offset, and clamps at both ends', () => {
    const d = { 0: 5, 1: 10, 2: 2.5 };
    expect(locate(PASSAGES, d, 0)).toEqual({ index: 0, offset: 0 });
    expect(locate(PASSAGES, d, 7)).toEqual({ index: 1, offset: 2 });
    expect(locate(PASSAGES, d, 15)).toEqual({ index: 2, offset: 0 });
    expect(locate(PASSAGES, d, 999)).toEqual({ index: 2, offset: 2.5 });
    expect(locate(PASSAGES, d, -4)).toEqual({ index: 0, offset: 0 });
    expect(locate([], {}, 3)).toEqual({ index: 0, offset: 0 });
  });

  it('formats m:ss and h:mm:ss', () => {
    expect(formatClock(72)).toBe('1:12');
    expect(formatClock(0)).toBe('0:00');
    expect(formatClock(3725)).toBe('1:02:05');
  });

  it('reads the duration of a WAV from its header', async () => {
    expect(await wavDuration(silentWav(1.5, 8000))).toBeCloseTo(1.5, 2);
    expect(await wavDuration(new Blob(['not audio at all, not audio at all, not audio at all']))).toBeNull();
  });
});

describe('sections from the headings', () => {
  const html =
    '<p>Opening words.</p><h2>A season of bad bets</h2><p>Body one.</p><h3>Why Grok did worst</h3><p>Body two.</p><nav><h2>Menu</h2></nav>';

  it('extracts the headings in order and leaves out page chrome', () => {
    expect(extractHeadings(html)).toEqual(['A season of bad bets', 'Why Grok did worst']);
    expect(extractHeadings('')).toEqual([]);
  });

  it('puts each heading at the passage that holds it, without changing how the text is split', () => {
    const text = prepareTextForTTS(html);
    const passages = splitTextIntoPassages(text);
    expect(passages.join(' ')).toContain('A season of bad bets');
    const sections = sectionsFor(extractHeadings(html), passages);
    expect(sections.map((s) => s.title)).toEqual(['A season of bad bets', 'Why Grok did worst']);
    expect(sections[0].passageIndex).toBeLessThanOrEqual(sections[1].passageIndex);
    expect(passages[sections[1].passageIndex]).toContain('Why Grok did worst');
  });

  it('starts with short passages so the first words play soon, then grows to the full size', () => {
    const sentence = (i: number) => `Sentence number ${i} of a story that carries on long enough to be a real one.`;
    const passages = splitTextIntoPassages(Array.from({ length: 30 }, (_, i) => sentence(i)).join(' '));
    expect(passages[0].length).toBeLessThanOrEqual(RAMP_CHARS[0]);
    expect(passages[1].length).toBeLessThanOrEqual(RAMP_CHARS[1]);
    expect(Math.max(...passages.slice(2).map((p) => p.length))).toBeGreaterThan(RAMP_CHARS[1]);
    expect(passages.every((p) => p.length <= MAX_PASSAGE_CHARS)).toBe(true);
  });

  it('finds the current section and drops headings that are not in the text', () => {
    const sections = sectionsFor(['One', 'Two', 'Missing'], ['intro', 'One then more', 'x', 'Two here']);
    expect(sections).toEqual([{ title: 'One', passageIndex: 1 }, { title: 'Two', passageIndex: 3 }]);
    expect(currentSectionIndex(sections, 0)).toBe(-1);
    expect(currentSectionIndex(sections, 2)).toBe(0);
    expect(currentSectionIndex(sections, 3)).toBe(1);
  });
});
