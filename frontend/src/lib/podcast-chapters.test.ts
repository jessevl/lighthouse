import { describe, expect, it } from 'vitest';
import { extractChapters } from './podcast-chapters';

describe('extractChapters', () => {
  it('reads every line of a list, not every other one', () => {
    const html = '<p>00:00 - Cold open<br>04:12 - Draining the sea<br>14:40 - The selection<br>23:05 - The first winter<br>31:30 - Villages by plan</p>';
    expect(extractChapters(html).map((c) => c.time)).toEqual([0, 252, 880, 1385, 1890]);
  });

  it('reads plain lines and stamps with an hour', () => {
    const chapters = extractChapters('0:00 - Intro\n5:30 - Middle\n1:02:15 — End');
    expect(chapters.map((c) => c.title)).toEqual(['Intro', 'Middle', 'End']);
    expect(chapters[2].time).toBe(3735);
  });

  it('gives nothing for a single timestamp', () => {
    expect(extractChapters('Recorded at 12:30 - on a Tuesday')).toEqual([]);
  });
});
