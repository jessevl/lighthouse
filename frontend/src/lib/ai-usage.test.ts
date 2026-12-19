/**
 * @file ai-usage.test.ts
 * @description The words of AI use: function names, compute and waits, failures, and the bars per function.
 */
import { describe, expect, it } from 'vitest';
import { cachedWords, computeWords, failedWords, functionWords, msWords, usageBars } from './ai-usage';

describe('AI use in words', () => {
  it('names the functions Lighthouse calls, and keeps an unknown one', () => {
    expect(functionWords('text/summary')).toBe('Summaries');
    expect(functionWords('speak')).toBe('Computer voice');
    expect(functionWords('text/new-thing')).toBe('text/new-thing');
  });
  it('says compute time and waits in the unit that reads best', () => {
    expect(computeWords(40.4)).toBe('40 s');
    expect(computeWords(12 * 60)).toBe('12 min');
    expect(computeWords(2.5 * 3600)).toBe('2.5 h');
    expect(msWords(900)).toBe('900 ms');
    expect(msWords(4100)).toBe('4.1 s');
  });
  it('counts errors and refusals as failed, and says the cache reuse', () => {
    expect(failedWords({})).toBe('none failed');
    expect(failedWords({ errors: 2, rejected: 1 })).toBe('3 failed');
    expect(cachedWords({ cached: 12 })).toBe('12 from the cache');
  });
  it('makes bars of compute per function, largest first, without the idle ones', () => {
    const bars = usageBars({ functions: { 'embed/text': { requests: 40, compute_s: 5 }, 'text/summary': { requests: 1, compute_s: 30 }, speak: { requests: 0, compute_s: 0 } } });
    expect(bars.map((b) => b.id)).toEqual(['text/summary', 'embed/text']);
    expect(bars[0]).toEqual({ id: 'text/summary', label: 'Summaries', value: 30, hint: '1 request' });
    expect(bars[1].hint).toBe('40 requests');
    expect(usageBars(undefined)).toEqual([]);
  });
});
