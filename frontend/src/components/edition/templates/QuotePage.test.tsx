import { describe, expect, it } from 'vitest';
import { bookPlace } from './QuotePage';

describe('where the open book goes on the Quote page', () => {
  it('stands beside the quote on a wide page, at most 420 x 280', () => {
    const place = bookPlace(1300, 500);
    expect(place?.side).toBe('beside');
    expect(place).toMatchObject({ w: 420, h: 280 });
  });

  it('stands above the quote on a narrow, tall page', () => {
    const place = bookPlace(340, 640);
    expect(place?.side).toBe('above');
    expect(place?.h).toBeLessThanOrEqual(280);
    expect(place?.w).toBeLessThanOrEqual(340);
  });

  it('is left out of a page too small for it', () => {
    expect(bookPlace(400, 300)).toBeNull();
  });
});
