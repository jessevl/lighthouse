import { describe, expect, it } from 'vitest';
import { highlightHue } from './quoteBook';

describe('highlightHue', () => {
  const list = [{ id: '1', color: 'green' }, { id: '2', color: '#cc4b3e' }, { id: '3', color: null }, { id: '4' }];

  it('takes the hue of the highlight the page quotes', () => {
    expect(highlightHue(list, '1')).toBe('green');
  });

  it('maps a stored css colour to its nearest hue', () => {
    expect(highlightHue(list, '2')).toBe('red');
  });

  it('is yellow with no colour, an unknown highlight or no list', () => {
    expect(highlightHue(list, '3')).toBe('yellow');
    expect(highlightHue(list, '4')).toBe('yellow');
    expect(highlightHue(list, '99')).toBe('yellow');
    expect(highlightHue(undefined, '1')).toBe('yellow');
  });
});
