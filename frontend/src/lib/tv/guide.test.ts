import { describe, expect, it } from 'vitest';
import type { TvProgramme } from '@/types/api';
import { detailOf, leftText, nowNext, progressOf, spanOf } from './guide';

const at = (h: number, m = 0) => new Date(2026, 10, 12, h, m).getTime();
const p = (title: string, from: number, to: number, extra: Partial<TvProgramme> = {}): TvProgramme => ({ title, start: from, stop: to, ...extra });
const list = [p('A', at(12), at(13)), p('B', at(13), at(14)), p('C', at(14), at(15, 30)), p('D', at(15, 30), at(16))];

describe('the TV guide', () => {
  it('finds what is on now, next and after', () => {
    expect(nowNext(list, at(13, 20))).toMatchObject({ now: { title: 'B' }, next: { title: 'C' }, later: { title: 'D' } });
    expect(nowNext(list, at(11)).now).toBeNull();
    expect(nowNext(list, at(11)).next?.title).toBe('A');
    expect(nowNext(list, at(17))).toEqual({ now: null, next: null, later: null });
    expect(nowNext(undefined, at(12))).toEqual({ now: null, next: null, later: null });
  });

  it('says how far in and how long is left', () => {
    expect(progressOf(list[1], at(13, 15))).toBe(0.25);
    expect(leftText(list[1], at(13, 15))).toBe('45 min left');
    expect(leftText(list[2], at(14, 10))).toBe('1 h 20 min left');
    expect(leftText(list[1], at(13, 59, ))).toBe('Ending');
  });

  it('writes times on a 24 hour clock and the episode line', () => {
    expect(spanOf(list[2])).toBe('14:00–15:30');
    expect(detailOf(p('Planet', 0, 1, { subtitle: 'Islands', episode: 'S2 E1' }))).toBe('Islands · S2 E1');
    expect(detailOf(p('Planet', 0, 1, { subtitle: 'Planet' }))).toBe('');
  });
});
