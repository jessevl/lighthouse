/**
 * @file description.ts
 * @description A video's description as safe HTML for the video page: only plain text structure survives (paragraphs, line breaks, lists, links, emphasis), links open in a new tab, bare addresses become links, and every timestamp ("9:30") becomes a link that seeks (`data-seek` in seconds). Plain-text descriptions keep their line breaks.
 * Used by: VideoPage.
 */
import { splitTimestamps } from '@/lib/youtube/chapters';

const DROP = new Set(['script', 'style', 'iframe', 'object', 'embed', 'form', 'input', 'button', 'svg', 'img', 'video', 'audio', 'link', 'meta', 'noscript', 'template', 'picture', 'source']);
const KEEP = new Set(['p', 'br', 'a', 'ul', 'ol', 'li', 'b', 'strong', 'i', 'em', 'blockquote', 'div', 'span', 'code', 'pre', 'h1', 'h2', 'h3', 'h4']);
const URL_RE = /https?:\/\/[^\s<>"']+/g;

const escapeHtml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function safeHref(href: string | null): string | null {
  if (!href) return null;
  try {
    const url = new URL(href, 'https://example.invalid');
    return ['http:', 'https:', 'mailto:'].includes(url.protocol) ? href : null;
  } catch {
    return null;
  }
}

/** Splits a run of text into text, links and timestamp links. */
function linkify(doc: Document, text: string): Node[] {
  const out: Node[] = [];
  let last = 0;
  const pushPlain = (chunk: string) => {
    for (const part of splitTimestamps(chunk)) {
      if ('text' in part) out.push(doc.createTextNode(part.text));
      else {
        const a = doc.createElement('a');
        a.setAttribute('href', '#');
        a.setAttribute('data-seek', String(part.t));
        a.className = 'wt-ts';
        a.textContent = part.label;
        out.push(a);
      }
    }
  };
  for (const m of text.matchAll(URL_RE)) {
    const at = m.index ?? 0;
    const url = m[0].replace(/[.,;:!?)\]]+$/, '');
    if (at > last) pushPlain(text.slice(last, at));
    const a = doc.createElement('a');
    a.setAttribute('href', url);
    a.setAttribute('target', '_blank');
    a.setAttribute('rel', 'noopener noreferrer');
    a.textContent = url;
    out.push(a);
    last = at + url.length;
  }
  if (last < text.length) pushPlain(text.slice(last));
  return out;
}

function clean(doc: Document, node: Node, inLink: boolean): void {
  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType === 3) {
      if (inLink) continue;
      const nodes = linkify(doc, child.textContent ?? '');
      if (nodes.length === 1 && nodes[0].nodeType === 3) continue;
      child.replaceWith(...nodes);
      continue;
    }
    if (child.nodeType !== 1) {
      child.remove();
      continue;
    }
    const el = child as Element;
    const tag = el.tagName.toLowerCase();
    if (DROP.has(tag)) {
      el.remove();
      continue;
    }
    if (!KEEP.has(tag)) {
      clean(doc, el, inLink);
      el.replaceWith(...Array.from(el.childNodes));
      continue;
    }
    const href = tag === 'a' ? safeHref(el.getAttribute('href')) : null;
    for (const attr of Array.from(el.attributes)) el.removeAttribute(attr.name);
    if (tag === 'a') {
      if (!href) {
        clean(doc, el, true);
        el.replaceWith(...Array.from(el.childNodes));
        continue;
      }
      el.setAttribute('href', href);
      el.setAttribute('target', '_blank');
      el.setAttribute('rel', 'noopener noreferrer');
      clean(doc, el, true);
      continue;
    }
    clean(doc, el, inLink);
  }
}

/** The description as safe, linked HTML. */
export function descriptionHtml(content: string | undefined | null): string {
  const raw = (content ?? '').trim();
  if (!raw) return '';
  const html = /<\/?[a-z][\s\S]*>/i.test(raw) ? raw : escapeHtml(raw).replace(/\r?\n/g, '<br>');
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  clean(doc, doc.body, false);
  return doc.body.innerHTML;
}

/** A comment's plain text as safe HTML: escaped, line breaks kept, addresses linked and timestamps seeking. */
export function commentHtml(text: string | undefined | null): string {
  const raw = (text ?? '').trim();
  if (!raw) return '';
  const doc = new DOMParser().parseFromString(`<body>${escapeHtml(raw).replace(/\r?\n/g, '<br>')}</body>`, 'text/html');
  clean(doc, doc.body, false);
  return doc.body.innerHTML;
}
