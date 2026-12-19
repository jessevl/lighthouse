import { describe, expect, it } from 'vitest';
import { elsewhereNote, minutesLeft, pickContinue, type ContinueCandidate } from './continue-model';

const c = (kind: ContinueCandidate['kind'], id: string, at: number): ContinueCandidate => ({ kind, id, at });

describe('pickContinue', () => {
  it('takes the three most recent when kinds are mixed', () => {
    const picked = pickContinue([c('story', 's1', 5), c('book', 'b1', 4), c('story', 's2', 3), c('story', 's3', 2)]);
    expect(picked.map((p) => p.id)).toEqual(['s1', 'b1', 's2']);
  });

  it('lets a book in even when stories are more recent', () => {
    const picked = pickContinue([c('story', 's1', 9), c('story', 's2', 8), c('story', 's3', 7), c('book', 'b1', 0)]);
    expect(picked.map((p) => p.id)).toEqual(['s1', 's2', 'b1']);
  });

  it('fills up with the same kind when nothing else is started', () => {
    const picked = pickContinue([c('story', 's1', 3), c('story', 's2', 2), c('story', 's3', 1), c('story', 's4', 0)]);
    expect(picked.map((p) => p.id)).toEqual(['s1', 's2', 's3']);
    expect(pickContinue([])).toEqual([]);
  });
});

describe('minutesLeft', () => {
  it('scales the reading time by what is left', () => {
    expect(minutesLeft(10, 0.4)).toBe('6 min');
    expect(minutesLeft(10, 0.99)).toBe('1 min');
    expect(minutesLeft(null, 0.5)).toBeNull();
    expect(minutesLeft(0, 0.5)).toBeNull();
  });
});

describe('elsewhereNote', () => {
  it('says which device', () => {
    expect(elsewhereNote('your phone')).toBe('on your phone');
  });
});
