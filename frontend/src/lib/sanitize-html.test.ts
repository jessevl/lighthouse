import { describe, expect, it } from 'vitest';
import { cleanArticle, cleanComment } from './sanitize-html';

describe('cleanComment', () => {
  it('keeps text formatting and links, opening links safely', () => {
    const out = cleanComment('<p>Hi <i>there</i> <a href="https://e.org/">x</a></p>');
    expect(out).toContain('<i>there</i>');
    expect(out).toContain('target="_blank"');
    expect(out).toContain('noopener noreferrer');
  });
  it.each([
    '<img src=x onerror=alert(1)>',
    '<a href="javascript:alert(1)">x</a>',
    '<iframe srcdoc="<script>alert(1)</script>"></iframe>',
    '<svg><animate onbegin=alert(1) /></svg>',
    '<form action="https://evil.example"><button formaction="https://evil.example">x</button></form>',
  ])('drops %s', (bad) => {
    expect(cleanComment(bad)).not.toMatch(/onerror|javascript:|srcdoc|<svg|<form|<iframe|formaction|<img/i);
  });
});

describe('cleanArticle', () => {
  it('keeps pictures and known video embeds only', () => {
    const out = cleanArticle('<img src="https://e.org/a.jpg"><iframe src="https://www.youtube.com/embed/abc"></iframe><iframe src="https://evil.example/embed/x"></iframe><object data="x"></object>');
    expect(out).toContain('<img src="https://e.org/a.jpg">');
    expect(out).toContain('youtube.com/embed/abc');
    expect(out).not.toMatch(/evil|<object/);
  });
  it('keeps the seek buttons of show notes', () => {
    expect(cleanArticle('<button data-seek="750" class="lh-ts">12:30</button>')).toContain('data-seek="750"');
  });
});

describe('decodeHtml', () => {
  it('decodes Reddit entities to markup text without building elements', async () => {
    const { decodeHtml } = await import('@/components/entries/CommentsPanel');
    expect(decodeHtml('&lt;p&gt;a &amp;amp; b&lt;/p&gt;')).toBe('<p>a &amp; b</p>');
    expect(decodeHtml('</textarea><img src=x onerror=alert(1)>')).toBe('</textarea><img src=x onerror=alert(1)>');
  });
});
