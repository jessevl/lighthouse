import { describe, expect, it } from 'vitest';
import { bindPages } from '@/lib/edition/binder';
import { gridOf } from '@/lib/edition/grid';
import { makeBinding } from '@/lib/edition/test-fixtures';
import { objectsOfPage } from './pageObjectsModel';

describe('objectsOfPage', () => {
  const binding = makeBinding({ count: 80, pictures: 0.3 });
  const pages = bindPages(binding, gridOf(7, 6), { read: new Set() }).filter((p) => p.kind !== 'end');

  it('gives every story without a picture an object, and none to a story with one', () => {
    for (const page of pages) {
      const objects = objectsOfPage(page, binding.cards);
      for (const slot of page.slots) {
        const card = slot.storyId === null ? undefined : binding.cards[slot.storyId];
        if (!card) continue;
        expect(objects.has(card.id)).toBe(!card.picture);
      }
    }
  });

  it('is the same every time', () => {
    const page = defined(pages[1]);
    expect([...objectsOfPage(page, binding.cards)]).toEqual([...objectsOfPage(page, binding.cards)]);
  });
});

/** Narrows a value the test has just arranged to exist; a miss fails the test with a clear message instead of a TypeError later. */
function defined<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('expected a value');
  return value;
}
