import { describe, expect, it } from 'vitest';
import { chapterAt, chapterEndAt, chapterIndexAt, cleanChapters, endAt, episodeRate, isFinished, wantedSound, resolveStart } from './rules';

describe('where an episode starts', () => {
  it('the newest of the local and the server position wins', () => {
    const server = { seconds: 300, updated_at: 2000 };
    expect(resolveStart({ server, local: { seconds: 120, at: 1000 }, duration: 3000 })).toBe(300);
    expect(resolveStart({ server, local: { seconds: 120, at: 3000 }, duration: 3000 })).toBe(120);
    expect(resolveStart({ server: null, local: { seconds: 90, at: 1 }, duration: 3000 })).toBe(90);
    expect(resolveStart({ server, local: null, duration: 3000 })).toBe(300);
    expect(resolveStart({ duration: 3000 })).toBe(0);
  });

  it('skip_intro moves a start inside the intro to the end of it, and leaves a later start alone', () => {
    expect(resolveStart({ duration: 3000, skipIntro: 45 })).toBe(45);
    expect(resolveStart({ server: { seconds: 20, updated_at: 1 }, duration: 3000, skipIntro: 45 })).toBe(45);
    expect(resolveStart({ server: { seconds: 600, updated_at: 1 }, duration: 3000, skipIntro: 45 })).toBe(600);
  });

  it('an intro rule longer than the episode is held 5 seconds short of its end', () => {
    expect(resolveStart({ duration: 30, skipIntro: 90 })).toBe(25);
  });

  it('an episode heard to the end starts again from the beginning', () => {
    expect(resolveStart({ server: { seconds: 2995, updated_at: 1 }, duration: 3000 })).toBe(0);
    expect(resolveStart({ server: { seconds: 2995, updated_at: 1 }, duration: 3000, skipIntro: 30 })).toBe(30);
    // inside the outro the show skips counts as heard
    expect(resolveStart({ server: { seconds: 2900, updated_at: 1 }, duration: 3000, skipOutro: 120 })).toBe(0);
  });
});

describe('the outro', () => {
  it('skip_outro treats duration minus skip_outro as the end', () => {
    expect(endAt(3000, 90)).toBe(2910);
    expect(endAt(3000)).toBe(3000);
    expect(endAt(0, 90)).toBe(Infinity);
    expect(isFinished(2910, 3000, 90)).toBe(true);
    expect(isFinished(2000, 3000, 90)).toBe(false);
    expect(isFinished(100, 0, 90)).toBe(false);
  });
});

describe('speed', () => {
  it('is the show\'s rule, else 1', () => {
    expect(episodeRate({ speed: 1.3 })).toBe(1.3);
    expect(episodeRate({ speed: 0 })).toBe(1);
    expect(episodeRate(null)).toBe(1);
    expect(episodeRate({ speed: 1 }, 1.5)).toBe(1.5);
    expect(episodeRate({ speed: 1.2 }, 1.5)).toBe(1.2);
  });
});

describe('chapters', () => {
  const chapters = cleanChapters([
    { t: 600, title: ' Middle ' },
    { t: 0, title: 'Cold open' },
    { t: 1800, title: 'End' },
    { t: 900, title: '   ' },
  ]);

  it('are sorted, trimmed and cleared of empty titles', () => {
    expect(chapters.map((c) => c.title)).toEqual(['Cold open', 'Middle', 'End']);
  });

  it('find the chapter a time falls in, and where it ends', () => {
    expect(chapterIndexAt(chapters, 0)).toBe(0);
    expect(chapterIndexAt(chapters, 599)).toBe(0);
    expect(chapterAt(chapters, 700)?.title).toBe('Middle');
    expect(chapterEndAt(chapters, 700, 3000)).toBe(1800);
    expect(chapterEndAt(chapters, 2000, 3000)).toBe(3000);
    expect(chapterIndexAt([], 5)).toBe(-1);
  });
});

describe('wantedSound', () => {
  it('lets a show override the default either way', () => {
    const d = { trim: true, boost: false };
    expect(wantedSound(null, d)).toEqual({ trim: true, boost: false });
    expect(wantedSound({ trim_silence: 'off', voice_boost: 'on' }, d)).toEqual({ trim: false, boost: true });
    expect(wantedSound({ trim_silence: '', voice_boost: '' }, d)).toEqual({ trim: true, boost: false });
  });
});
