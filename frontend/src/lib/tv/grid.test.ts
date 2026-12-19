import { describe, expect, it } from 'vitest';
import { blocksOf, gridStart, offsetOf, ticksOf } from './grid';

const at = (h: number, m: number) => new Date(2026, 10, 12, h, m).getTime();

describe('the guide grid', () => {
  it('starts at the half hour now falls in, with a mark every half hour', () => {
    expect(gridStart(at(13, 47))).toBe(at(13, 30));
    expect(gridStart(at(13, 12))).toBe(at(13, 0));
    expect(ticksOf(at(13, 0), at(14, 30)).length).toBe(3);
  });

  it('places programmes by time, cut at the edges of the window', () => {
    const list = [
      { start: at(12, 0), stop: at(13, 15), title: 'Began earlier' },
      { start: at(13, 15), stop: at(14, 0), title: 'Inside' },
      { start: at(14, 0), stop: at(16, 0), title: 'Goes on' },
      { start: at(16, 0), stop: at(17, 0), title: 'Outside' },
    ];
    const blocks = blocksOf(list, at(13, 0), at(15, 0), 2);
    expect(blocks.map((b) => b.p.title)).toEqual(['Began earlier', 'Inside', 'Goes on']);
    expect(blocks[0]).toMatchObject({ left: 0, width: 30, cutStart: true, cutEnd: false });
    expect(blocks[1]).toMatchObject({ left: 30, width: 90 });
    expect(blocks[2]).toMatchObject({ left: 120, width: 120, cutEnd: true });
    expect(offsetOf(at(13, 30), at(13, 0), 2)).toBe(60);
  });
});
