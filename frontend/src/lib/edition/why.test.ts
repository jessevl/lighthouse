/**
 * @file why.test.ts
 * @description The "Why here" line: the lead, a held story, a feed the person finishes, long reads, Read later and arrivals.
 */
import { describe, expect, it } from 'vitest';
import { makeBinding } from './test-fixtures';
import { whyHere } from './why';

describe('why here', () => {
  const b = makeBinding({ count: 40 });
  const sec = (kind: string) => b.sections.find((s) => s.kind === kind);
  const base = (kind: string) => {
    const section = defined(sec(kind));
    return { section, card: b.cards[section.storyIds[0]], binding: b };
  };
  it('says why a story is in the folder, the long reads and the briefing', () => {
    expect(whyHere(base('folder'))).toBe(`New in ${defined(sec('folder')).title}`);
    if (sec('long')) expect(whyHere(base('long'))).toMatch(/^A long read, about \d+ min$/);
    if (sec('briefing')) expect(whyHere(base('briefing'))).toBe('Short, from a quiet folder today');
  });
  it('prefers the lead, the hold, and a feed you finish', () => {
    const t = base('top');
    expect(whyHere({ ...t, binding: { ...b, lead: t.card.id } })).toBe('You chose this as the lead');
    expect(whyHere({ ...t, binding: { ...b, held: [t.card.id] } })).toBe('Held from yesterday');
    expect(whyHere({ ...t, finished: true })).toBe(`You finish most of what ${t.card.feedTitle} runs`);
    expect(whyHere({ ...t, finished: false })).not.toMatch(/finish/);
  });
  it('knows a long read with a strong picture, Read later and arrivals', () => {
    const t = base('folder');
    const top = { id: 'top', kind: 'top' as const, title: 'Top stories' };
    expect(whyHere({ ...t, section: top, card: { ...t.card, minutes: 14, strongPicture: true } })).toBe('A long read with a strong picture');
    expect(whyHere({ ...t, section: top, card: { ...t.card, minutes: 14, strongPicture: false } })).toBe('A long read, about 14 min');
    expect(whyHere({ ...t, section: { id: 'later', kind: 'later', title: 'Read later' } })).toBe('In your Read later');
    expect(whyHere({ ...t, section: { id: 'new', kind: 'new', title: 'Since this morning' } })).toMatch(/^Arrived after \d\d:\d\d$/);
  });
});

/** Narrows a value the test has just arranged to exist; a miss fails the test with a clear message instead of a TypeError later. */
function defined<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('expected a value');
  return value;
}
