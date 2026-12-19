import { describe, expect, it } from 'vitest';
import { countryFromLanguage } from './podcast-browse';

describe('the Browse country', () => {
  it('follows the region of the language, else the language, else the United States', () => {
    expect(countryFromLanguage('nl-NL')).toBe('nl');
    expect(countryFromLanguage('en-GB')).toBe('gb');
    expect(countryFromLanguage('de')).toBe('de');
    expect(countryFromLanguage('en-ZZ')).toBe('us');
    expect(countryFromLanguage(undefined)).toBe('us');
  });
});
