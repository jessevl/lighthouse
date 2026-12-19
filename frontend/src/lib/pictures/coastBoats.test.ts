/**
 * @file coastBoats.test.ts
 * @description Held stories become at most three boats, the newest holds, each on its feed's hue.
 */
import { describe, expect, it } from 'vitest';
import { heldBoats } from './coastBoats';

const held = (...ids: string[]) => ids.map((id) => ({ id, feedId: `f${id}` }));

describe('heldBoats', () => {
  it('has no boats when nothing is held', () => {
    expect(heldBoats([], () => 'blue')).toEqual([]);
  });

  it('gives each held story a boat on its hue', () => {
    expect(heldBoats(held('4', '9'), (feed) => (feed === 'f4' ? 'green' : 'pink'))).toEqual([
      { id: '4', hue: 'green' },
      { id: '9', hue: 'pink' },
    ]);
  });

  it('keeps the three newest holds', () => {
    expect(heldBoats(held('1', '2', '3', '4', '5'), () => 'gray').map((b) => b.id)).toEqual(['3', '4', '5']);
  });
});
