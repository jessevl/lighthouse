/**
 * @file article-anchor.ts
 * @description Where a highlight sits in a story, and how it is found again. An anchor is the quoted text, its start and end as offsets into the story's text (`root.textContent`) and the index of the block (paragraph, list item, heading, quote) it starts in. `resolveAnchor` checks the offsets against the text first; when the story's HTML changed (a full-text fetch, a feed that edited the story) it searches for the quote, nearest to the old place first, and lets whitespace differ. `paintHighlights` wraps each found range in `<mark class="lh-hl">` without touching the text, and `clearHighlights` takes the marks away again. The DOM parts work on any element, so the scrolling reader, the paged reader and the tests share them.
 * Used by: components/entries/useArticleHighlights, stores/articleHighlights, the Commonplace (resolve by text).
 */
import { markColor } from '@/lib/book-highlights';

export interface Anchor {
  paragraph: number;
  start: number;
  end: number;
  text: string;
}

export interface PaintedHighlight {
  id: string;
  color: string;
  note?: string;
  start: number;
  end: number;
}

/** Elements a paragraph index counts: the blocks a reader would call a paragraph. */
export const BLOCK_SELECTOR = 'p, li, h1, h2, h3, h4, h5, h6, blockquote, pre, figcaption, td, th, dd, dt';

const WS = /\s+/g;
const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Finds a quote in the story's text. The old offsets win when they still hold the quote; otherwise the exact match
 * nearest to the old start; otherwise a match where whitespace differs. null when the quote is gone.
 */
export function resolveAnchor(text: string, anchor: Pick<Anchor, 'start' | 'end' | 'text'>): { start: number; end: number } | null {
  const quote = anchor.text;
  if (!quote.trim()) return null;
  if (anchor.end <= text.length && text.slice(anchor.start, anchor.end) === quote) return { start: anchor.start, end: anchor.end };

  let best: { start: number; end: number } | null = null;
  const consider = (start: number, end: number) => {
    if (!best || Math.abs(start - anchor.start) < Math.abs(best.start - anchor.start)) best = { start, end };
  };
  for (let from = text.indexOf(quote); from !== -1; from = text.indexOf(quote, from + 1)) consider(from, from + quote.length);
  if (best) return best;

  const words = quote.trim().split(WS).map(escapeRegExp);
  if (words.length === 0) return null;
  const loose = new RegExp(words.join('\\s+'), 'g');
  for (const m of text.matchAll(loose)) consider(m.index, m.index + m[0].length);
  return best;
}

/** The text offset of a point in the story (the length of all text before it). -1 when the point is outside the root. */
export function offsetOf(root: Element, node: Node, offset: number): number {
  if (!root.contains(node)) return -1;
  const probe = root.ownerDocument.createRange();
  probe.selectNodeContents(root);
  try {
    probe.setEnd(node, offset);
  } catch {
    return -1;
  }
  return probe.toString().length;
}

/** The anchor of a selection inside the root; null for an empty or outside one. */
export function anchorFromRange(root: Element, range: Range): Anchor | null {
  const start = offsetOf(root, range.startContainer, range.startOffset);
  const end = offsetOf(root, range.endContainer, range.endOffset);
  if (start < 0 || end <= start) return null;
  const text = (root.textContent ?? '').slice(start, end);
  if (!text.trim()) return null;
  return { paragraph: paragraphAt(root, start), start, end, text };
}

/** The index of the block that holds the offset (the last block that starts at or before it). */
export function paragraphAt(root: Element, offset: number): number {
  const blocks = root.querySelectorAll(BLOCK_SELECTOR);
  let found = 0;
  blocks.forEach((block, index) => {
    const at = offsetOf(root, block, 0);
    if (at >= 0 && at <= offset) found = index;
  });
  return found;
}

/** A range over the story's text from offset to offset (the text nodes are walked, so marks do not matter). */
export function rangeOfOffsets(root: Element, start: number, end: number): Range {
  const range = root.ownerDocument.createRange();
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let pos = 0;
  let startSet = false;
  for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
    const len = n.data.length;
    if (!startSet && start <= pos + len) {
      range.setStart(n, Math.max(start - pos, 0));
      startSet = true;
    }
    if (startSet && end <= pos + len) {
      range.setEnd(n, Math.max(end - pos, 0));
      return range;
    }
    pos += len;
  }
  if (!startSet) range.selectNodeContents(root);
  return range;
}

/** Takes every highlight mark out of the root and joins the text it split. */
export function clearHighlights(root: Element): void {
  const marks = root.querySelectorAll('mark.lh-hl');
  if (marks.length === 0) return;
  marks.forEach((mark) => {
    const parent = mark.parentNode;
    if (!parent) return;
    while (mark.firstChild) parent.insertBefore(mark.firstChild, mark);
    parent.removeChild(mark);
  });
  root.normalize();
}

function textNodes(root: Element): Text[] {
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const out: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) out.push(n as Text);
  return out;
}

/**
 * Wraps one range of the story's text in marks (one per text node it crosses). Later highlights are painted over
 * earlier ones, so two that overlap show the newer colour on the shared words.
 */
function wrap(root: Element, h: PaintedHighlight & { text?: string }): void {
  let pos = 0;
  let first = true;
  for (const node of textNodes(root)) {
    const len = node.data.length;
    const from = Math.max(h.start - pos, 0);
    const to = Math.min(h.end - pos, len);
    pos += len;
    if (to <= from) {
      if (pos >= h.end) break;
      continue;
    }
    let target = node;
    if (to < len) target.splitText(to);
    if (from > 0) target = target.splitText(from);
    const mark = root.ownerDocument.createElement('mark');
    mark.className = 'lh-hl';
    mark.dataset.hl = h.id;
    mark.style.setProperty('--hl', markColor(h.color));
    if (h.note) mark.dataset.note = '1';
    // The first piece is the one to reach with the keyboard; the rest follow it.
    if (first) {
      mark.tabIndex = 0;
      mark.setAttribute('role', 'button');
      mark.setAttribute('aria-label', `Highlight${h.note ? ' with a note' : ''}: ${(h.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 80)}`);
      first = false;
    }
    target.parentNode?.insertBefore(mark, target);
    mark.appendChild(target);
    if (pos >= h.end) break;
  }
}

/**
 * Draws highlights on the root, replacing earlier marks. Each is found by `resolveAnchor` (a highlight whose quote is
 * gone is not drawn). Returns the ones that moved, with their new offsets, so the store can send the move to the server.
 */
export function paintHighlights(root: Element, highlights: readonly (PaintedHighlight & { text: string })[]): { moved: PaintedHighlight[]; lost: string[] } {
  clearHighlights(root);
  const text = root.textContent ?? '';
  const moved: PaintedHighlight[] = [];
  const lost: string[] = [];
  const found: (PaintedHighlight & { text: string })[] = [];
  for (const h of highlights) {
    const at = resolveAnchor(text, h);
    if (!at) {
      lost.push(h.id);
      continue;
    }
    if (at.start !== h.start || at.end !== h.end) moved.push({ ...h, ...at });
    found.push({ ...h, ...at });
  }
  // Offsets are into the unsplit text and wrapping never changes the text, so each range can be wrapped in turn.
  for (const h of found) wrap(root, h);
  return { moved, lost };
}
