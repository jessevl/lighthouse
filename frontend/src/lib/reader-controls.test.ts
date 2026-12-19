import { describe, expect, it } from 'vitest';
import { hideControlsChoice, shouldAutoHide } from './reader-controls';

describe('reader controls hide delay', () => {
  it('treats 0 as never', () => {
    expect(shouldAutoHide(0 * 1000)).toBe(false);
    expect(shouldAutoHide(-1)).toBe(false);
    expect(shouldAutoHide(Number.NaN)).toBe(false);
  });

  it('hides after a positive delay', () => {
    expect(shouldAutoHide(2000)).toBe(true);
    expect(shouldAutoHide(4000)).toBe(true);
  });

  it('maps stored seconds to one of the three choices', () => {
    expect(hideControlsChoice(0)).toBe(0);
    expect(hideControlsChoice(1)).toBe(2);
    expect(hideControlsChoice(2)).toBe(2);
    expect(hideControlsChoice(4)).toBe(4);
    expect(hideControlsChoice(15)).toBe(4);
  });
});
