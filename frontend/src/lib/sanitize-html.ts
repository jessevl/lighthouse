/**
 * @file sanitize-html.ts
 * @description The allowlist (DOMPurify) every outside HTML passes before it reaches dangerouslySetInnerHTML: comments fetched from Hacker News and Reddit (`cleanComment`), podcast show notes and stored article bodies (`cleanArticle`). The backend sanitises feed and page HTML on the way in; this is the second wall, and the only one for text the browser fetches itself. Links open in a new tab with rel="noopener noreferrer". No scripts, forms, SVG, styles, srcdoc; article video iframes only from YouTube and Vimeo embed addresses.
 * Used by: CommentsPanel, StoryPanel (via selectTopComment), ArticleContent, ShowNotes.
 */
import DOMPurify from 'dompurify';

const purify = DOMPurify();

const EMBED_SRC = /^(https:)?\/\/(www\.)?(youtube\.com|youtube-nocookie\.com|player\.vimeo\.com)\/(embed|video)\/[\w-]+(\?[\w=&%.:,-]*)?$/i;

purify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName === 'A' && node.getAttribute('href')) {
    node.setAttribute('target', '_blank');
    node.setAttribute('rel', 'noopener noreferrer');
  }
  if (node.tagName === 'IFRAME' && !EMBED_SRC.test(node.getAttribute('src') ?? '')) node.remove();
});

const COMMENT_TAGS = ['a', 'b', 'i', 'em', 'strong', 'p', 'br', 'pre', 'code', 'blockquote', 'ul', 'ol', 'li', 'sup', 'sub', 's', 'del', 'span', 'div', 'hr', 'h1', 'h2', 'h3', 'h4', 'table', 'thead', 'tbody', 'tr', 'th', 'td'];

/** A fetched comment (Hacker News or Reddit HTML) as safe HTML: text formatting and links only. */
export function cleanComment(html: string): string {
  return purify.sanitize(html, { ALLOWED_TAGS: COMMENT_TAGS, ALLOWED_ATTR: ['href', 'class', 'colspan', 'rowspan'], ALLOW_DATA_ATTR: false });
}

/** Article or show-notes HTML as safe HTML: reading markup, pictures, media and known video embeds. */
export function cleanArticle(html: string): string {
  return purify.sanitize(html, {
    ALLOWED_TAGS: [...COMMENT_TAGS, 'abbr', 'address', 'article', 'aside', 'bdi', 'bdo', 'big', 'caption', 'center', 'cite', 'col', 'colgroup', 'dd', 'details', 'dfn', 'dl', 'dt', 'figcaption', 'figure', 'footer', 'header', 'hgroup', 'ins', 'kbd', 'main', 'mark', 'nav', 'picture', 'q', 'rp', 'rt', 'ruby', 'samp', 'section', 'small', 'strike', 'summary', 'tfoot', 'time', 'tt', 'u', 'var', 'wbr', 'img', 'source', 'audio', 'video', 'track', 'iframe', 'button'],
    ALLOWED_ATTR: ['href', 'src', 'srcset', 'sizes', 'alt', 'title', 'class', 'id', 'lang', 'dir', 'width', 'height', 'loading', 'type', 'media', 'controls', 'preload', 'loop', 'muted', 'poster', 'playsinline', 'colspan', 'rowspan', 'headers', 'scope', 'span', 'align', 'start', 'reversed', 'datetime', 'cite', 'open', 'kind', 'srclang', 'label', 'default', 'allowfullscreen', 'frameborder', 'target', 'rel', 'data-seek', 'data-fn', 'data-standfirst', 'role'],
    ALLOW_DATA_ATTR: false,
    ADD_DATA_URI_TAGS: [],
  });
}
