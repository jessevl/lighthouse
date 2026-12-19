import { describe, expect, it } from 'vitest';
import { activeSleepChoice, fadeVolume, nextSleepChoice, sleepChoices, sleepExpired, sleepFor, sleepLabel } from './sleep';

describe('the sleep timer', () => {
  it('fades the last 10 seconds in a straight line', () => {
    expect(fadeVolume(60_000)).toBe(1);
    expect(fadeVolume(10_000)).toBe(1);
    expect(fadeVolume(5_000)).toBeCloseTo(0.5, 5);
    expect(fadeVolume(0)).toBe(0);
    expect(fadeVolume(-100)).toBe(0);
  });

  it('starts from a choice', () => {
    expect(sleepFor(null, 0)).toBeNull();
    expect(sleepFor('end', 0)).toEqual({ kind: 'end' });
    expect(sleepFor('chapter', 0)).toEqual({ kind: 'end', chapter: true });
    expect(sleepFor(30, 1000)).toEqual({ kind: 'minutes', endsAt: 1000 + 30 * 60_000 });
  });

  it('cycles off, end of chapter, end of episode, 5 to 60 minutes and back to off', () => {
    const seen: unknown[] = [];
    let current = sleepFor(null, 0);
    for (let i = 0; i < 10; i++) {
      const choice = nextSleepChoice(current, { chapters: true });
      seen.push(choice);
      current = sleepFor(choice, Date.now());
    }
    expect(seen).toEqual(['chapter', 'end', 5, 10, 15, 30, 45, 60, null, 'chapter']);
  });

  it('leaves out end of chapter when there are no chapters', () => {
    expect(sleepChoices({ chapters: false })).toEqual([null, 'end', 5, 10, 15, 30, 45, 60]);
  });

  it('says what is set, in plain words', () => {
    expect(sleepLabel(null, 'episode')).toBe('Sleep');
    expect(sleepLabel({ kind: 'end', chapter: true }, 'episode')).toBe('End of chapter');
    expect(sleepLabel({ kind: 'end' }, 'episode')).toBe('End of episode');
    expect(sleepLabel({ kind: 'end' }, 'story')).toBe('End of story');
    expect(sleepLabel({ kind: 'minutes', endsAt: 1000 + 12 * 60_000 - 5 }, 'episode', 1000)).toBe('12 min');
  });

  it('runs out at its time and only then', () => {
    const sleep = sleepFor(15, 0);
    expect(sleepExpired(sleep, 14 * 60_000)).toBe(false);
    expect(sleepExpired(sleep, 15 * 60_000)).toBe(true);
    expect(sleepExpired({ kind: 'end' }, 1e12)).toBe(false);
    expect(sleepExpired(null, 1e12)).toBe(false);
  });
});

describe('the sleep menu', () => {
  it('ticks the end choices; a minutes timer shows its time left on the pill instead', () => {
    expect(activeSleepChoice(null)).toBeNull();
    expect(activeSleepChoice({ kind: 'end' })).toBe('end');
    expect(activeSleepChoice({ kind: 'end', chapter: true })).toBe('chapter');
    expect(activeSleepChoice({ kind: 'minutes', endsAt: 5 })).toBeNull();
  });
});
