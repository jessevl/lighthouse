import { beforeEach, describe, expect, it } from 'vitest';
import { cadenceText, finishRate, finishText, frontLine, keepFeed, keptFeeds, shouldOfferPause } from './feed-front';
import type { StoryProgress } from './story-progress';

const rec = (id: string, feedId: string, fraction: number, updatedAt = 1000): StoryProgress => ({
  id, fraction, updatedAt, title: 't', feedId, feedTitle: 'f', readingTime: 5,
});
const newest = (n: number, status = 'read') => Array.from({ length: n }, (_, i) => ({ id: String(i + 1), status }));

describe('cadenceText', () => {
  it('speaks in weeks, then months, then rarely', () => {
    expect(cadenceText(6.2)).toBe('about 6 a week');
    expect(cadenceText(0.6)).toBe('about 1 a week');
    expect(cadenceText(0.25)).toBe('about 1 a month');
    expect(cadenceText(0.1)).toBe('rarely');
    expect(cadenceText(0)).toBe('rarely');
  });
});

describe('finish rate', () => {
  it('counts local opens of this feed only', () => {
    const rs = [rec('1', '7', 0.99), rec('2', '7', 0.5), rec('3', '8', 0.99), rec('4', '7', 0.99, 0), rec('5', '7', 0.01)];
    expect(finishRate('7', rs)).toEqual({ opened: 2, finished: 1, rate: 0.5 });
  });
  it('says so when nothing was opened', () => {
    expect(finishText(finishRate('7', []))).toBe("You haven't opened one yet");
  });
  it('gives a rate from five opens, a count before', () => {
    const many = Array.from({ length: 10 }, (_, i) => rec(String(i + 1), '7', i < 7 ? 1 : 0.4));
    expect(finishText(finishRate('7', many))).toBe('You finish about 7 in 10 you open');
    expect(finishText(finishRate('7', many.slice(6, 9)))).toBe("You've finished 1 of the 3 you opened");
  });
  it('builds the line', () => {
    const many = Array.from({ length: 10 }, (_, i) => rec(String(i + 1), '7', i < 7 ? 1 : 0.4));
    expect(frontLine({ per_week: 6, unread: 43 }, finishRate('7', many))).toBe('About 6 a week · 43 unread · You finish about 7 in 10 you open');
  });
});

describe('shouldOfferPause', () => {
  it('offers when the newest 40 are read and none was opened here', () => {
    expect(shouldOfferPause({ newest_40: newest(40) }, [])).toBe(true);
  });
  it('ignores stub records', () => {
    expect(shouldOfferPause({ newest_40: newest(40) }, [rec('3', '7', 0.2, 0)])).toBe(true);
  });
  it('holds back when one was opened here, one is unread, or there are fewer than 40', () => {
    expect(shouldOfferPause({ newest_40: newest(40) }, [rec('3', '7', 0.2)])).toBe(false);
    expect(shouldOfferPause({ newest_40: [...newest(39), { id: '99', status: 'unread' }] }, [])).toBe(false);
    expect(shouldOfferPause({ newest_40: newest(39) }, [])).toBe(false);
  });
});

describe('Keep it', () => {
  beforeEach(() => localStorage.clear());
  it('remembers feeds once', () => {
    keepFeed('4');
    keepFeed('4');
    keepFeed('9');
    expect(keptFeeds()).toEqual(['4', '9']);
  });
});
