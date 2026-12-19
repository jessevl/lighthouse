/**
 * @file article-typesetting.ts
 * @description Typesets a story's HTML for the reader: the language, a drop cap on the first paragraph (pages), one pull
 * quote (two-column pages, long stories), the footnote map, margin notes (scroll mode with room) and a "Notes" heading.
 * It works on the sanitised HTML with DOMParser and returns HTML again, so the reader still injects one string. It is deterministic.
 * Used by: components/entries/ArticleContent.
 */
import { detectLanguage, type Lang } from './lang';

export interface Footnote {
  /** The id of the note in the story's own list. */
  id: string;
  /** The note as plain text, without its back-link. */
  text: string;
}

export interface TypesetOptions {
  /** Pages: the drop cap and the pull quote belong to them. */
  paged: boolean;
  /** Resolved columns on the page. */
  columns: 1 | 2;
  /** Scroll mode with room beside the column: notes sit in the margin. */
  marginNotes: boolean;
}

export interface TypesetResult {
  html: string;
  lang: Lang | null;
  footnotes: Footnote[];
  dropCap: boolean;
  pullQuote: string | null;
}

export const DROP_CAP_MIN_CHARS = 160;
export const PULL_QUOTE_MIN_WORDS = 1200;
export const PULL_QUOTE_MIN_CHARS = 70;
export const PULL_QUOTE_MAX_CHARS = 180;
const PULL_QUOTE_IDEAL = 120;

const BLOCK_SKIP = 'blockquote, figure, li, table, aside, pre, header, nav';

const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

/** Paragraphs of running prose: not in a quote, a figure, a list or a table. */
function proseParagraphs(root: ParentNode): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>('p')).filter((p) => !p.closest(BLOCK_SKIP) && clean(p.textContent).length > 0);
}

/** The first paragraph takes a drop cap when it starts with a letter and is at least 160 characters long. */
export function pickDropCapParagraph(root: ParentNode): HTMLElement | null {
  const first = proseParagraphs(root)[0];
  if (!first) return null;
  const text = clean(first.textContent);
  return text.length >= DROP_CAP_MIN_CHARS && /^\p{L}/u.test(text) ? first : null;
}

function sentencesOf(text: string): string[] {
  return (text.match(/[^.!?…]+[.!?…]+["”’')\]]*/g) ?? []).map(clean);
}

function scoreSentence(s: string): number {
  return -Math.abs(s.length - PULL_QUOTE_IDEAL) + (/["“”«»]/.test(s) ? 15 : 0);
}

/**
 * One sentence of 70-180 characters from the paragraphs lying between 30 and 70 percent of the story, closest to 120
 * characters, with a bonus for quotation marks. The first best sentence wins, so the choice never changes.
 */
export function choosePullQuote(paragraphs: string[]): { sentence: string; index: number } | null {
  const total = paragraphs.reduce((sum, p) => sum + p.length, 0);
  if (total === 0) return null;
  let seen = 0;
  let best: { sentence: string; index: number; score: number } | null = null;
  paragraphs.forEach((p, index) => {
    const middle = (seen + p.length / 2) / total;
    seen += p.length;
    if (middle < 0.3 || middle > 0.7) return;
    for (const sentence of sentencesOf(p)) {
      if (sentence.length < PULL_QUOTE_MIN_CHARS || sentence.length > PULL_QUOTE_MAX_CHARS) continue;
      const score = scoreSentence(sentence);
      if (!best || score > best.score) best = { sentence, index, score };
    }
  });
  return best ? { sentence: (best as { sentence: string }).sentence, index: (best as { index: number }).index } : null;
}

const NOTE_SELECTOR = 'a[href^="#fn"], a[href*="footnote"], sup > a[href^="#"]';

function hashOf(a: Element): string | null {
  const href = a.getAttribute('href') ?? '';
  const at = href.indexOf('#');
  if (at < 0 || at === href.length - 1) return null;
  try {
    return decodeURIComponent(href.slice(at + 1));
  } catch {
    return href.slice(at + 1);
  }
}

/**
 * The reference to note map. A reference counts when its target sits in a list or section in the second half of the story
 * (after the reference); the note's own back-links are not references.
 */
export function findFootnotes(root: ParentNode): { notes: Footnote[]; refs: Array<{ ref: HTMLAnchorElement; id: string }> } {
  const all = Array.from(root.querySelectorAll('*'));
  const order = new Map<Element, number>(all.map((el, i) => [el, i]));
  const byId = new Map<string, Element>();
  for (const el of all) {
    const id = el.getAttribute('id');
    if (id && !byId.has(id)) byId.set(id, el);
  }
  const notes = new Map<string, Footnote>();
  const refs: Array<{ ref: HTMLAnchorElement; id: string }> = [];
  for (const ref of Array.from(root.querySelectorAll<HTMLAnchorElement>(NOTE_SELECTOR))) {
    const id = hashOf(ref);
    const target = id ? byId.get(id) : undefined;
    if (!id || !target || target.contains(ref)) continue;
    const inEndMatter = !!target.closest('ol, ul, dl, section, aside, div');
    const at = order.get(target) ?? 0;
    if (!inEndMatter || at < all.length * 0.5 || at < (order.get(ref) ?? 0)) continue;
    if (!notes.has(id)) {
      const copy = target.cloneNode(true) as Element;
      copy.querySelectorAll('a').forEach((a) => {
        const back = byId.get(hashOf(a) ?? '');
        if (back && (order.get(back) ?? 0) < (order.get(target) ?? 0)) a.remove();
      });
      const text = clean(copy.textContent).replace(/^[\d[\]().:]+\s+/, '');
      if (!text) continue;
      notes.set(id, { id, text });
    }
    refs.push({ ref, id });
  }
  return { notes: Array.from(notes.values()), refs };
}

function topLevel(el: Element, root: Element): Element {
  let node = el;
  while (node.parentElement && node.parentElement !== root) node = node.parentElement;
  return node;
}

export function typesetArticle(html: string, options: TypesetOptions): TypesetResult {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  const root = doc.body;
  const text = clean(root.textContent);
  const lang = detectLanguage(text);
  const words = text ? text.split(' ').length : 0;
  const result: TypesetResult = { html, lang, footnotes: [], dropCap: false, pullQuote: null };
  let changed = false;

  const { notes, refs } = findFootnotes(root);
  if (notes.length > 0) {
    changed = true;
    result.footnotes = notes;
    const byId = new Map(notes.map((n) => [n.id, n]));
    for (const { ref, id } of refs) {
      ref.classList.add('lh-fnref');
      ref.setAttribute('data-fn', id);
      if (options.marginNotes) {
        const note = doc.createElement('span');
        note.className = 'lh-mnote';
        note.setAttribute('role', 'note');
        note.textContent = byId.get(id)?.text ?? '';
        (ref.closest('sup') ?? ref).insertAdjacentElement('afterend', note);
      }
    }
    // The original list stays, under a "Notes" heading.
    const first = root.querySelector(`[id="${notes[0].id.replace(/"/g, '\\"')}"]`);
    let list = first?.closest('ol, ul, dl') ?? first ?? null;
    const parent = list?.parentElement;
    if (list && parent && parent !== root && /foot|note/i.test(`${parent.className} ${parent.id}`)) list = parent;
    const before = list?.previousElementSibling;
    if (list && !(before && /^H[1-6]$/.test(before.tagName))) {
      const heading = doc.createElement('h2');
      heading.className = 'lh-notes-title';
      heading.textContent = 'Notes';
      list.insertAdjacentElement('beforebegin', heading);
    }
  }

  if (options.paged) {
    const cap = pickDropCapParagraph(root);
    if (cap) {
      cap.classList.add('lh-dropcap');
      result.dropCap = true;
      changed = true;
    }
    if (options.columns === 2 && words >= PULL_QUOTE_MIN_WORDS) {
      const paragraphs = proseParagraphs(root);
      const pick = choosePullQuote(paragraphs.map((p) => clean(p.textContent)));
      if (pick) {
        const source = topLevel(paragraphs[pick.index], root);
        let anchor: Element = source;
        for (let i = 0; i < 2 && anchor.nextElementSibling; i += 1) anchor = anchor.nextElementSibling;
        const aside = doc.createElement('aside');
        aside.className = 'lh-pull';
        aside.setAttribute('aria-hidden', 'true');
        aside.textContent = pick.sentence;
        anchor.insertAdjacentElement('afterend', aside);
        result.pullQuote = pick.sentence;
        changed = true;
      }
    }
  }

  if (changed) result.html = root.innerHTML;
  return result;
}
