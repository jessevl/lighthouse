/**
 * @file useBookSearch.ts
 * @description Search inside the open EPUB. The query is debounced; the book is read one section at a time (each loaded, its text
 * kept, unloaded) and the hits stream into the list as sections finish. A section is followed by a yield to the browser, and a new
 * query, or closing the reader, cancels the run in flight. Section texts are kept for the session so typing on only re-scans strings.
 * A hit holds its place in the text, not a CFI: the CFI is made when the reader jumps to it (`locate`), which loads that one section again.
 * The same file holds `useSearchHitMark`, which lights the active hit on the page.
 * Used by: EPUBReader, EpubSearch.
 */
import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import type { Book as EpubBook, Rendition } from 'epubjs';
import { buildIndex, findMatches, MAX_HITS, normalizeQuery, snippetAround, type Snippet, type TextIndex } from '@/lib/book-search';
import { bookInternals, type EpubSection } from './epubInternals';

export interface SearchHit {
  /** Order in the list. */
  id: number;
  /** The section's place in the spine. */
  spine: number;
  /** Where the match starts in the section's collapsed text, and its length. */
  start: number;
  length: number;
  chapter: string;
  snippet: Snippet;
}

export type SearchStatus = 'idle' | 'searching' | 'done';

const DEBOUNCE_MS = 120;
const yieldToBrowser = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** The text nodes of a loaded section's body, in order. */
function textNodes(doc: Document): Text[] {
  const nodes: Text[] = [];
  const body = doc.body;
  if (!body) return nodes;
  const walker = doc.createTreeWalker(body, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => (node.parentElement?.closest('script, style') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n as Text);
  return nodes;
}

function sections(book: EpubBook | null): EpubSection[] {
  const internals = bookInternals(book);
  return internals?.spine?.spineItems ?? internals?.spine?.items ?? [];
}

/** Loads a section and hands back its text nodes and index; the caller unloads. */
async function readSection(book: EpubBook, section: EpubSection): Promise<{ nodes: Text[]; index: TextIndex } | null> {
  const internals = bookInternals(book);
  if (!section.load || !internals?.load) return null;
  try {
    await section.load(internals.load.bind(internals));
    const doc = section.document;
    if (!doc) return null;
    const nodes = textNodes(doc);
    return { nodes, index: buildIndex(nodes.map((n) => n.data)) };
  } catch {
    return null;
  }
}

export function useBookSearch(epubRef: MutableRefObject<EpubBook | null>, chapterOfSpine: (spineIndex: number) => string) {
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [status, setStatus] = useState<SearchStatus>('idle');
  const [truncated, setTruncated] = useState(false);
  const runRef = useRef(0);
  const flushRef = useRef<(() => void) | null>(null);
  const textCache = useRef(new Map<number, string>());
  const chapterRef = useRef(chapterOfSpine);
  useEffect(() => {
    chapterRef.current = chapterOfSpine;
  });

  useEffect(() => {
    const q = normalizeQuery(query);
    const run = ++runRef.current;
    if (!q) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- an emptied query clears the list it replaces
      setHits([]);
      setStatus('idle');
      setTruncated(false);
      return;
    }
    setStatus('searching');
    const start = async () => {
      flushRef.current = null;
      const book = epubRef.current;
      const list = sections(book);
      const out: SearchHit[] = [];
      let capped = false;
      setHits([]);
      setTruncated(false);
      for (let i = 0; i < list.length && book; i++) {
        if (runRef.current !== run) return;
        const section = list[i];
        const spine = typeof section.index === 'number' ? section.index : i;
        let text = textCache.current.get(spine);
        if (text === undefined) {
          const read = await readSection(book, section);
          section.unload?.();
          text = read?.index.text ?? '';
          textCache.current.set(spine, text);
          if (runRef.current !== run) return;
        }
        const found = findMatches(text, q, MAX_HITS - out.length);
        for (const start of found) {
          out.push({ id: out.length, spine, start, length: q.length, chapter: chapterRef.current(spine), snippet: snippetAround(text, start, q.length) });
        }
        if (out.length >= MAX_HITS) capped = true;
        if (found.length > 0) setHits(out.slice());
        if (capped) break;
        await yieldToBrowser();
      }
      if (runRef.current !== run) return;
      setTruncated(capped);
      setStatus('done');
    };
    const timer = setTimeout(start, DEBOUNCE_MS);
    // Enter does not wait out the pause after the last key.
    flushRef.current = () => {
      clearTimeout(timer);
      void start();
    };
    return () => {
      clearTimeout(timer);
      flushRef.current = null;
    };
  }, [query, epubRef]);

  // Leaving the reader stops a run in flight.
  useEffect(() => {
    const runs = runRef;
    return () => {
      runs.current++;
    };
  }, []);

  /** The CFI of a hit, made from its section's text again; null when the section cannot be read. */
  const locate = useCallback(
    async (hit: SearchHit): Promise<string | null> => {
      const book = epubRef.current;
      const section = sections(book).find((s, i) => (typeof s.index === 'number' ? s.index : i) === hit.spine);
      if (!book || !section) return null;
      const read = await readSection(book, section);
      try {
        const doc = section.document;
        if (!read || !doc || !section.cfiFromRange) return null;
        const { index, nodes } = read;
        const last = hit.start + hit.length - 1;
        const from = nodes[index.chunk[hit.start]];
        const to = nodes[index.chunk[last]];
        if (!from || !to) return null;
        const range = doc.createRange();
        range.setStart(from, index.offset[hit.start]);
        range.setEnd(to, index.offset[last] + 1);
        return section.cfiFromRange(range);
      } catch {
        return null;
      } finally {
        section.unload?.();
      }
    },
    [epubRef],
  );

  /** Starts the pending search now instead of after the typing pause. */
  const flush = useCallback(() => flushRef.current?.(), []);

  return { query, setQuery, hits, status, truncated, locate, flush };
}

/** Lights one range on the page as the active search hit, and takes it off again. */
export function useSearchHitMark(renditionRef: MutableRefObject<Rendition | null>, einkMode: boolean) {
  const litRef = useRef<string | null>(null);
  const clear = () => {
    const cfi = litRef.current;
    litRef.current = null;
    if (!cfi) return;
    try {
      renditionRef.current?.annotations.remove(cfi, 'highlight');
    } catch {
      // already gone with its page
    }
  };
  const show = (cfi: string) => {
    clear();
    const rendition = renditionRef.current;
    if (!rendition) return;
    try {
      rendition.annotations.add('highlight', cfi, {}, undefined, 'ep-hit', {
        fill: einkMode ? 'rgba(0, 0, 0, 0)' : 'var(--coral)',
        'fill-opacity': einkMode ? '1' : '0.4',
        'mix-blend-mode': einkMode ? 'normal' : 'multiply',
      });
      litRef.current = cfi;
    } catch {
      // an unusable range stays unlit
    }
  };
  return { show, clear };
}
