import { describe, expect, it } from 'vitest';
import { anchorFromRange, clearHighlights, paintHighlights, resolveAnchor } from './article-anchor';

const HTML = '<p>The lamp turns slowly.</p><p>Ships pass in the <em>night</em> and never stop.</p><ul><li>Oil</li></ul>';

function root(html = HTML) {
  const el = document.createElement('div');
  el.innerHTML = html;
  document.body.appendChild(el);
  return el;
}

describe('resolveAnchor', () => {
  const text = 'The lamp turns slowly. Ships pass in the night and never stop.';
  it('keeps the offsets while they still hold the quote', () => {
    expect(resolveAnchor(text, { start: 4, end: 8, text: 'lamp' })).toEqual({ start: 4, end: 8 });
  });
  it('searches for the quote, nearest to the old place first', () => {
    const t = 'lamp one. a long gap of words here. lamp two.';
    expect(resolveAnchor(t, { start: 40, end: 44, text: 'lamp' })).toEqual({ start: 36, end: 40 });
    expect(resolveAnchor(t, { start: 2, end: 6, text: 'lamp' })).toEqual({ start: 0, end: 4 });
  });
  it('lets whitespace differ', () => {
    expect(resolveAnchor('Ships pass\nin the night', { start: 0, end: 0, text: 'pass in  the' })).toEqual({ start: 6, end: 17 });
  });
  it('gives up when the quote is gone', () => {
    expect(resolveAnchor(text, { start: 0, end: 4, text: 'beacon' })).toBeNull();
    expect(resolveAnchor(text, { start: 0, end: 1, text: '  ' })).toBeNull();
  });
});

describe('anchorFromRange', () => {
  it('records offsets, the quote and the block index, across inline elements', () => {
    const el = root();
    const p2 = el.querySelectorAll('p')[1];
    const range = document.createRange();
    range.setStart(p2.firstChild as Text, 6);
    range.setEnd((p2.querySelector('em') as Element).firstChild as Text, 3);
    const a = anchorFromRange(el, range);
    if (!a) throw new Error('no anchor');
    expect(a.text).toBe('pass in the nig');
    expect(a.paragraph).toBe(1);
    expect((el.textContent ?? '').slice(a.start, a.end)).toBe(a.text);
  });
  it('is null for a point outside or an empty range', () => {
    const el = root();
    const other = document.createElement('p');
    other.textContent = 'elsewhere';
    const range = document.createRange();
    range.selectNodeContents(other);
    expect(anchorFromRange(el, range)).toBeNull();
    const empty = document.createRange();
    empty.setStart((el.querySelector('p') as Element).firstChild as Text, 2);
    empty.setEnd((el.querySelector('p') as Element).firstChild as Text, 2);
    expect(anchorFromRange(el, empty)).toBeNull();
  });
});

describe('paintHighlights', () => {
  it('wraps the text without changing it and clears again', () => {
    const el = root();
    const before = el.textContent;
    const start = (before ?? '').indexOf('night and');
    const res = paintHighlights(el, [{ id: 'a', color: 'green', start, end: start + 9, text: 'night and' }]);
    expect(res.lost).toEqual([]);
    expect(el.textContent).toBe(before);
    const marks = [...el.querySelectorAll('mark.lh-hl')];
    expect(marks.length).toBe(2);
    expect(marks.map((m) => m.textContent).join('')).toBe('night and');
    expect(marks[0].getAttribute('data-hl')).toBe('a');
    clearHighlights(el);
    expect(el.querySelectorAll('mark').length).toBe(0);
    expect(el.innerHTML).toBe(HTML);
  });
  it('re-anchors after the html changed and reports the move', () => {
    const el = root('<p>New first paragraph here.</p>' + HTML);
    const res = paintHighlights(el, [{ id: 'a', color: 'yellow', start: 4, end: 8, text: 'lamp' }]);
    expect(res.moved).toHaveLength(1);
    expect(el.querySelector('mark.lh-hl')?.textContent).toBe('lamp');
    expect(res.moved[0].start).toBe((el.textContent ?? '').indexOf('lamp'));
  });
  it('reports a highlight whose quote is gone and draws nothing', () => {
    const el = root();
    const res = paintHighlights(el, [{ id: 'x', color: 'yellow', start: 0, end: 6, text: 'vanished' }]);
    expect(res.lost).toEqual(['x']);
    expect(el.querySelector('mark')).toBeNull();
  });
  it('paints twice without stacking marks', () => {
    const el = root();
    const h = [{ id: 'a', color: 'blue', start: 4, end: 8, text: 'lamp' }];
    paintHighlights(el, h);
    paintHighlights(el, h);
    expect(el.querySelectorAll('mark.lh-hl').length).toBe(1);
  });
});
