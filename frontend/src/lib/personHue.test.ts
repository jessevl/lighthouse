/**
 * @file personHue.test.ts
 * @description A person's hue is one of the ten and the same for the same id.
 */
import { describe, expect, it } from 'vitest';
import { HUE_NAMES } from '@frameer/lib/hues';
import { personHue } from './personHue';

describe('personHue', () => {
  it('is one of the hues, and stable per id', () => {
    expect(HUE_NAMES).toContain(personHue('abc123'));
    expect(personHue('abc123')).toBe(personHue('abc123'));
    expect(HUE_NAMES).toContain(personHue(''));
  });
});
