import { describe, expect, it } from 'vitest';
import { commentHtml, descriptionHtml } from './description';

describe('descriptionHtml', () => {
  it('turns timestamps into seek links', () => {
    const html = descriptionHtml('<p>1:12 marking out · 9:30 chopping</p>');
    expect(html).toContain('<a href="#" data-seek="72" class="wt-ts">1:12</a>');
    expect(html).toContain('data-seek="570"');
  });

  it('keeps line breaks of a plain-text description and escapes it', () => {
    const html = descriptionHtml(['First line', '4:40 sawing a & b', 'last'].join('\n'));
    expect(html).toContain('First line<br>');
    expect(html).toContain('data-seek="280"');
    expect(html).toContain('a &amp; b<br>last');
  });

  it('removes scripts, frames, images, handlers and unsafe links', () => {
    const html = descriptionHtml('<p onclick="x()">Hi <script>alert(1)</script><iframe src="https://e"></iframe><img src="x"><a href="javascript:alert(1)">bad</a></p>');
    expect(html).not.toMatch(/script|iframe|<img|onclick|javascript:/i);
    expect(html).toContain('Hi');
    expect(html).toContain('bad');
  });

  it('opens links in a new tab and links bare addresses', () => {
    const html = descriptionHtml('<a href="https://example.com/a" style="color:red">site</a> and https://example.org/path.');
    expect(html).toContain('href="https://example.com/a" target="_blank" rel="noopener noreferrer"');
    expect(html).not.toContain('style=');
    expect(html).toContain('<a href="https://example.org/path" target="_blank" rel="noopener noreferrer">https://example.org/path</a>.');
  });

  it('does not turn a timestamp inside a link into a nested link', () => {
    const html = descriptionHtml('<a href="https://example.com/t=1:12">watch at 1:12</a>');
    expect(html.match(/<a /g)).toHaveLength(1);
  });

  it('unwraps tags it does not know and handles empty input', () => {
    expect(descriptionHtml('<section><font>kept text</font></section>')).toBe('kept text');
    expect(descriptionHtml('')).toBe('');
    expect(descriptionHtml(null)).toBe('');
  });
});

describe('commentHtml', () => {
  it('escapes the text, keeps line breaks, links addresses and seeks on timestamps', () => {
    const html = commentHtml('At 2:15 <b>this</b> & that\nsee https://example.com/a.');
    expect(html).toContain('data-seek="135"');
    expect(html).toContain('&lt;b&gt;this&lt;/b&gt; &amp; that<br>');
    expect(html).toContain('<a href="https://example.com/a" target="_blank" rel="noopener noreferrer">https://example.com/a</a>.');
    expect(html).not.toMatch(/<b>/);
    expect(commentHtml('')).toBe('');
  });
});
