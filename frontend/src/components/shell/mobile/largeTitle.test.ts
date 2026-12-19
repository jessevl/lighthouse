import { describe, expect, it } from 'vitest';
import { subtitleFor } from './largeTitle';

describe('subtitleFor', () => {
  it('reads the unread count', () => {
    expect(subtitleFor(128)).toBe('128 unread');
  });
  it('has no subtitle when a view has no count', () => {
    expect(subtitleFor(null)).toBeUndefined();
  });
});
