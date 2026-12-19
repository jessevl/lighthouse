import { describe, expect, it } from 'vitest';
import { notesToHtml, stampSeconds } from './notes';

describe('show notes', () => {
  it('takes out the gaps: empty paragraphs, runs of line breaks, rules at the edges and in a row', () => {
    const html = notesToHtml('<hr><p>One</p><p>&nbsp;</p><p><br></p><p>Two<br><br><br>three<br></p><hr><hr><p>Four <b></b>five</p><hr>');
    expect(html).toBe('<p>One</p><p>Two<br>three</p><hr><p>Four five</p>');
  });

  it('keeps a space that parts two words, and pictures', () => {
    expect(notesToHtml('<p>a<span> </span>b</p><p><img src="x.png"></p>')).toBe('<p>a<span> </span>b</p><p><img src="x.png"></p>');
  });

  it('drops a publisher player widget and unsized icons (a black triangle filled the notes)', () => {
    const widget = '<ul role="list"><li><a data-episode="x" href="#play" role="button"><svg viewBox="0 0 18.4 24.4"><path d="M0 24.4l18.4-12.2L0 0"/></svg><span>Play</span></a><a href="#pause" role="button"><svg width="100%" height="100%" viewBox="0 0 1 1"></svg><span>Pause</span></a></li></ul><p>Text</p>';
    expect(notesToHtml(widget)).toBe('<p>Text</p>');
    expect(notesToHtml('<p><svg viewBox="0 0 9 9"></svg>Hi</p>')).toBe('<p>Hi</p>');
    expect(notesToHtml('<p><svg width="16" height="16" viewBox="0 0 9 9"></svg>Hi</p>')).toContain('<svg');
  });

  it('turns timestamps into seek buttons', () => {
    const html = notesToHtml('<p>12:40 The selection, and 1:02:15 the end.</p>');
    expect(html).toContain('<button type="button" class="lh-ts" data-seek="760">12:40</button>');
    expect(html).toContain('data-seek="3735"');
  });

  it('leaves stamps inside links alone, and stamps past the end of the episode as text', () => {
    const html = notesToHtml('<p><a href="https://example.com">at 5:00</a> and 90:00</p>', 3000);
    expect(html).not.toContain('data-seek="300"');
    expect(html).not.toContain('data-seek="5400"');
    expect(html).toContain('90:00');
  });

  it('ignores numbers that cannot be a time', () => {
    expect(stampSeconds(undefined, '5', '75')).toBeNull();
    expect(stampSeconds('1', '75', '00')).toBeNull();
    expect(stampSeconds(undefined, '2', '03')).toBe(123);
    expect(notesToHtml('<p>Ratio 3:99 and v1.2:3</p>')).not.toContain('data-seek');
  });

  it('removes scripts, frames and event handlers, and opens links in a new tab', () => {
    const html = notesToHtml('<p onclick="x()">Hi <a href="javascript:alert(1)" onmouseover="y()">link</a></p><script>bad()</script><iframe src="https://x"></iframe>');
    expect(html).not.toContain('script');
    expect(html).not.toContain('iframe');
    expect(html).not.toContain('onclick');
    expect(html).not.toContain('javascript:');
    expect(html).toContain('target="_blank"');
  });
});
