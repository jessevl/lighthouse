import { describe, expect, it } from 'vitest';
import { HIGHLIGHT_FAVOURITES, highlightHue, markColor } from './book-highlights';

describe('markColor', () => {
  it('maps hue names to the marker variables', () => {
    expect(markColor('yellow')).toBe('var(--hue-yellow-mark)');
    expect(markColor('Purple')).toBe('var(--hue-purple-mark)');
  });

  it('keeps yellow for an empty value', () => {
    expect(markColor('')).toBe('var(--hue-yellow-mark)');
    expect(markColor(undefined)).toBe('var(--hue-yellow-mark)');
  });

  it('passes older CSS colours through unchanged', () => {
    expect(markColor('rgba(255, 223, 0, 0.3)')).toBe('rgba(255, 223, 0, 0.3)');
    expect(markColor('#ffd400')).toBe('#ffd400');
  });
});

describe('highlightHue', () => {
  it('reads hue names, legacy names and colours', () => {
    expect(highlightHue('green')).toBe('green');
    expect(highlightHue('amber')).toBe('yellow');
    expect(highlightHue('#3f7fd1')).toBe('blue');
    expect(highlightHue('nonsense')).toBe('yellow');
  });
});

describe('HIGHLIGHT_FAVOURITES', () => {
  it('offers the six favourites', () => {
    expect(HIGHLIGHT_FAVOURITES).toEqual(['yellow', 'green', 'blue', 'pink', 'orange', 'purple']);
  });
});
