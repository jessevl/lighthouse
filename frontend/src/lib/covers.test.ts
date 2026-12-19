import { describe, expect, it } from 'vitest';
import { feedPattern, patternFamily, PATTERN_FAMILIES } from './covers';
import { HUE_NAMES } from '@frameer/lib/hues';

const base = { hue: 'teal' as const, width: 84, height: 62 };

describe('feedPattern', () => {
  it('is deterministic', () => {
    expect(feedPattern('7', { ...base, mode: 'light' })).toBe(feedPattern('7', { ...base, mode: 'light' }));
    expect(feedPattern('7', { ...base, mode: 'light' })).not.toBe(feedPattern('8', { ...base, mode: 'light' }));
  });
  it('spreads over every family across 100 ids', () => {
    const seen = new Set(Array.from({ length: 100 }, (_, i) => patternFamily(String(i + 1))));
    expect(seen.size).toBe(PATTERN_FAMILIES.length);
  });
  it('has no hex colours in light and dark, only hue variables', () => {
    for (let id = 1; id <= 100; id++) {
      for (const mode of ['light', 'dark'] as const) {
        const svg = feedPattern(String(id), { ...base, hue: HUE_NAMES[id % 10], mode });
        expect(svg).not.toMatch(/#[0-9a-fA-F]{3,6}\b/);
        expect(svg).toContain('var(--hue-');
        expect(svg).toContain('aria-hidden="true"');
      }
    }
  });
  it('uses ink strokes and no hue paint or solid fills under e-ink', () => {
    for (let id = 1; id <= 30; id++) {
      const svg = feedPattern(String(id), { ...base, mode: 'eink' });
      expect(svg).toContain('var(--ink)');
      expect(svg).not.toContain('--hue-');
      expect(svg).toContain('fill="none"');
    }
  });
});
