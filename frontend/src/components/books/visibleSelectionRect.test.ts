import { describe, expect, it } from 'vitest';
import { visibleSelectionRect } from './EpubReaderChrome';

const line = (left: number, right: number, top: number) => ({ left, right, top, bottom: top + 20 });

describe('visibleSelectionRect', () => {
  it('centres on the lines that are on screen, leaving out those of a page that is not shown', () => {
    const rect = visibleSelectionRect([line(-1200, -700, 100), line(100, 600, 120)], 0, 0, 1440);
    expect(rect).toMatchObject({ left: 100, right: 600, top: 120 });
  });
  it('keeps to the page of the first line in a spread', () => {
    const rect = visibleSelectionRect([line(300, 650, 100), line(800, 1200, 100)], 0, 0, 1440);
    expect(rect).toMatchObject({ left: 300, right: 650 });
  });
  it('has nothing when no line is on screen', () => {
    expect(visibleSelectionRect([line(-500, -100, 0)], 0, 0, 1440)).toBeNull();
  });
});
