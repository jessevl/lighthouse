/**
 * @file EpubReaderChrome.tsx
 * @description The EPUB reader's chrome: the light capsule of controls that fades while reading (close, title and chapter, Contents, Aa, offline, more); it is the shared `.lh-capsule`, and More is the shared Menu; the Contents card that floats over the left page (chapters read, the current one in coral, this chapter's highlights); the one-line progress with a tick per chapter; and the small menu that offers the six favourite colours and Copy when text is selected. Presentational: EPUBReader owns every state and handler and passes them in. The hooks here only read the open book (chapter starts, page numbers) and add their own listeners to the rendition; none touches pagination or layout.
 * Used by: EPUBReader.
 */
/* eslint-disable react-refresh/only-export-components -- the chrome exports its context, hooks and helpers with its components; hot reload falls back to a full reload */
import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject, type ReactNode, type Ref } from 'react';
import type { Book as EpubBook, Contents, Rendition } from 'epubjs';
import { bookInternals, type EpubSection } from './epubInternals';
import { LineIcon } from '@/icons/LineIcon';
import { Menu } from '@/components/ui/Menu';
import { HIGHLIGHT_FAVOURITES, highlightHue, markColor } from '@/lib/book-highlights';
import { formatDuration } from '@/lib/format-duration';
import { useBooksStore } from '@/stores/books';
import { useToastsStore } from '@/stores/toasts';
import { dockEdge, lookupHint, lookupTerm, panelSide } from '@/lib/selection-dock';
import { BookCover } from './BookCover';
import { chapterIndexForSpine, chapterTicks, currentChapterIndex, type ChapterStart } from './epubChapters';
import type { Book, BookBookmark, BookHighlight } from '@/types/api';
import './epubReader.css';
import { ReaderFooter } from '@/components/reader/ReaderFooter';
import { useCapsuleFold } from '@/components/reader/useCapsuleFold';
import { LookupCard } from './LookupCard';

/** Space and Enter on a chrome button must press the button: the reader's keyboard hook would turn them into page turns. */
const pressKeysStayHere = (event: React.KeyboardEvent) => {
  if (event.key === ' ' || event.key === 'Enter') event.stopPropagation();
};

export interface ReaderTone {
  /** The page colour is dark: the capsule and the footer turn dark with it. */
  dark: boolean;
  /** The page's text colour, which the footer's labels and track borrow. */
  fg: string;
}

const toneStyle = (tone: ReaderTone) => ({ ['--ep-fg' as string]: tone.fg });

// ---------------------------------------------------------------- hooks

const WORDS_PER_LOCATION = 260;
const WORDS_PER_MINUTE = 250;

/**
 * Chapter starts for the Contents card and the ticks, read from the open book once its locations exist (read-only), and the
 * whole-book reading time, which the library uses to say how long a book has left.
 */
export function useEpubChapters(epubRef: MutableRefObject<EpubBook | null>, locationsReady: boolean, tocItems: ReadonlyArray<{ label: string; href: string }>, bookId: string) {
  const setBookMinutes = useBooksStore((s) => s.setBookMinutes);
  const [chapters, setChapters] = useState<ChapterStart[]>([]);

  useEffect(() => {
    const epub = bookInternals(epubRef.current);
    if (!epub || tocItems.length === 0) {
      setChapters([]);
      return;
    }
    const spineItems: EpubSection[] = epub.spine?.spineItems ?? epub.spine?.items ?? [];
    const sectionFor = (href: string) => {
      const bare = href.split('#')[0];
      try {
        const direct = epub.spine?.get(bare);
        if (direct) return direct;
      } catch {
        // fall through to a suffix match
      }
      return spineItems.find((s) => s.href === bare || (bare && s.href?.endsWith(bare))) ?? null;
    };
    const locations = locationsReady ? epub.locations : null;
    const total = locations?.total ?? 0;
    if (total > 0) setBookMinutes(bookId, Math.ceil(((total + 1) * WORDS_PER_LOCATION) / WORDS_PER_MINUTE));

    setChapters(
      tocItems.map((item) => {
        const section = sectionFor(item.href || '');
        const spineIndex: number = typeof section?.index === 'number' ? section.index : -1;
        if (!section || !locations || total <= 0) return { spineIndex, start: null, page: null };
        try {
          const index = locations.locationFromCfi(`epubcfi(${section.cfiBase}!/4/1:0)`);
          const start = locations.percentageFromLocation(Math.max(0, index));
          return { spineIndex, start: Number.isFinite(start) ? start : null, page: Number.isFinite(index) ? Math.max(0, index) + 1 : null };
        } catch {
          return { spineIndex, start: null, page: null };
        }
      }),
    );
  }, [epubRef, locationsReady, tocItems, bookId, setBookMinutes]);

  const ticks = useMemo(() => chapterTicks(chapters), [chapters]);

  /** The Contents entry a highlight falls in, by its range's place in the spine. */
  const chapterOf = useCallback(
    (cfi: string): number => {
      try {
        const section = bookInternals(epubRef.current)?.spine?.get(cfi);
        return typeof section?.index === 'number' ? chapterIndexForSpine(chapters, section.index) : -1;
      } catch {
        return -1;
      }
    },
    [epubRef, chapters],
  );

  /** The page a highlight is on, as the reader counts pages. */
  const pageOf = useCallback(
    (cfi: string): number | null => {
      try {
        const locations = bookInternals(epubRef.current)?.locations;
        if (!locations || !((locations.total ?? 0) > 0)) return null;
        const index = locations.locationFromCfi(cfi);
        return Number.isFinite(index) ? Math.max(0, index) + 1 : null;
      } catch {
        return null;
      }
    },
    [epubRef],
  );

  return { chapters, ticks, chapterOf, pageOf };
}

/** Opens Contents once the book is ready when the library's Contents button asked for it. */
export function useOpenContentsRequest(ready: boolean, open: () => void) {
  useEffect(() => {
    if (ready && useBooksStore.getState().consumeContentsRequest()) open();
  }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps -- `open` is the caller's closure; the request is consumed once when the book becomes ready
}

export interface MarkRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/**
 * Paints the book's highlights in their marker colours, and repaints when one is added, recoloured or removed. Tapping a painted
 * highlight calls `onTap` with its id and where it sits, which opens the highlight's menu.
 */
export function useEpubHighlightPaint(
  renditionRef: MutableRefObject<Rendition | null>,
  ready: boolean,
  highlights: BookHighlight[],
  tone: ReaderTone,
  einkMode: boolean,
  onTap?: (id: string, rect: MarkRect) => void,
) {
  const painted = useRef(new Map<string, string>());
  const tapRef = useRef(onTap);
  useEffect(() => {
    tapRef.current = onTap;
  });
  useEffect(() => {
    const rendition = renditionRef.current;
    if (!ready || !rendition) return;
    const live = new Set(highlights.map((h) => h.id));
    for (const [id, cfi] of painted.current) {
      if (live.has(id)) continue;
      try {
        rendition.annotations.remove(cfi, 'highlight');
      } catch {
        // already gone
      }
      painted.current.delete(id);
    }
    for (const h of highlights) {
      try {
        // Replacing in place keeps one mark per highlight whoever painted it first.
        rendition.annotations.remove(h.cfi_range, 'highlight');
        rendition.annotations.add(
          'highlight',
          h.cfi_range,
          { id: h.id },
          (event: Event) => {
            const target = event.target instanceof Element ? event.target : null;
            const box = target?.getBoundingClientRect();
            if (box) tapRef.current?.(h.id, { left: box.left, right: box.right, top: box.top, bottom: box.bottom });
          },
          'ep-hl',
          {
            fill: einkMode ? 'rgba(0, 0, 0, 0.18)' : markColor(h.color),
            'fill-opacity': '1',
            'mix-blend-mode': tone.dark || einkMode ? 'normal' : 'multiply',
          },
        );
        painted.current.set(h.id, h.cfi_range);
      } catch {
        // an unusable range stays unpainted
      }
    }
  }, [renditionRef, ready, highlights, tone.dark, einkMode]);
}

interface Selection {
  cfiRange: string;
  text: string;
  rect: MarkRect;
  contents: Contents;
}

/** What the menu is about: a fresh selection, or a highlight already made (right after making it, or tapped later). */
type Target = { kind: 'new'; selection: Selection } | { kind: 'hl'; id: string; rect: MarkRect; contents?: Contents };

const copyText = async (text: string) => {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    try {
      document.execCommand('copy');
    } catch {
      // nothing more to try
    }
    document.body.removeChild(area);
  }
};

/**
 * Selecting text offers the six favourite colours, Note and Copy; a highlight tapped later offers the same with Remove, and its
 * colour. Picking a colour stores a highlight and the menu stays on it so a note can follow ("Note" opens a small editor under it).
 * Listens to the rendition's own `selected` event (its own effect, not the one that builds the rendition).
 * `chapterFor` names the chapter of a range; a new highlight stores it so the Highlights view can export it.
 */
/**
 * Where the selection menu is centred: the lines of the selection that are on screen, on the page the first of them is on (a spread has two). A selection that runs on from a page that is not shown would otherwise centre the menu on the off-screen part and the clamp would park it at the edge.
 */
export function visibleSelectionRect(rects: Array<{ left: number; right: number; top: number; bottom: number }>, dx: number, dy: number, viewportWidth: number): MarkRect | null {
  const lines = rects
    .map((r) => ({ left: r.left + dx, right: r.right + dx, top: r.top + dy, bottom: r.bottom + dy }))
    .filter((r) => r.right - r.left > 1 && r.right > 0 && r.left < viewportWidth);
  if (lines.length === 0) return null;
  const middle = viewportWidth / 2;
  const first = lines[0];
  const onFirstPage = (r: (typeof lines)[number]) => ((r.left + r.right) / 2 < middle) === ((first.left + first.right) / 2 < middle);
  const page = lines.filter(onFirstPage);
  return {
    left: Math.max(Math.min(...page.map((r) => r.left)), 0),
    right: Math.min(Math.max(...page.map((r) => r.right)), viewportWidth),
    top: Math.min(...page.map((r) => r.top)),
    bottom: Math.max(...page.map((r) => r.bottom)),
  };
}

export function useEpubSelection(
  renditionRef: MutableRefObject<Rendition | null>,
  ready: boolean,
  bookId: string,
  tone: ReaderTone,
  einkMode: boolean,
  chapterFor: (cfi: string) => string,
  /** The book's language tag, for Look up. */
  language = 'en',
): { node: ReactNode; openHighlight: (id: string, rect: MarkRect) => void; active: boolean } {
  const [target, setTarget] = useState<Target | null>(null);
  const [noteOpen, setNoteOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [lookupOpen, setLookupOpen] = useState(false);
  const cleanupRef = useRef<(() => void) | null>(null);
  const highlights = useBooksStore((s) => s.highlights);

  const dismiss = useCallback(() => {
    cleanupRef.current?.();
    cleanupRef.current = null;
    setTarget(null);
    setNoteOpen(false);
    setLookupOpen(false);
  }, []);

  const openHighlight = useCallback((id: string, rect: MarkRect) => {
    cleanupRef.current?.();
    cleanupRef.current = null;
    setNoteOpen(false);
    setTarget({ kind: 'hl', id, rect });
  }, []);

  useEffect(() => {
    const rendition = renditionRef.current;
    if (!ready || !rendition) return;

    const onSelected = (cfiRange: string, contents: Contents) => {
      cleanupRef.current?.();
      cleanupRef.current = null;
      const win = contents?.window as Window | undefined;
      const doc = contents?.document as Document | undefined;
      if (!win || !doc) return;
      const text = (win.getSelection()?.toString() ?? '').replace(/\s+/g, ' ').trim();
      if (!text) {
        setTarget(null);
        return;
      }
      try {
        const liveRange = contents.range(cfiRange);
        const frame = win.frameElement?.getBoundingClientRect();
        const dx = frame?.left ?? 0;
        const dy = frame?.top ?? 0;
        const rect = visibleSelectionRect(Array.from(liveRange.getClientRects()), dx, dy, window.innerWidth) ?? (() => {
          const range = liveRange.getBoundingClientRect();
          return { left: range.left + dx, right: range.right + dx, top: range.top + dy, bottom: range.bottom + dy };
        })();
        // The menu goes away with the selection.
        const onChange = () => {
          if (!(win.getSelection()?.toString() ?? '').trim()) dismiss();
        };
        doc.addEventListener('selectionchange', onChange);
        cleanupRef.current = () => doc.removeEventListener('selectionchange', onChange);
        setNoteOpen(false);
        setTarget({ kind: 'new', selection: { cfiRange, text, rect, contents } });
      } catch {
        setTarget(null);
      }
    };
    rendition.on('selected', onSelected);
    // A page turn leaves the selection behind.
    rendition.on('relocated', dismiss);
    return () => {
      rendition.off('selected', onSelected);
      rendition.off('relocated', dismiss);
      dismiss();
    };
  }, [renditionRef, ready, dismiss]);

  // Escape closes the menu (or the note editor) before it can close the reader.
  const open = target !== null;
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      if (noteOpen) setNoteOpen(false);
      else if (lookupOpen) setLookupOpen(false);
      else dismiss();
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [open, noteOpen, lookupOpen, dismiss]);

  if (!target) return { node: null, openHighlight, active: false };

  const store = useBooksStore.getState();
  const stored = target.kind === 'hl' ? highlights.find((h) => h.id === target.id) : undefined;
  // A highlight removed elsewhere takes its menu with it.
  if (target.kind === 'hl' && !stored) return { node: null, openHighlight, active: false };

  const text = target.kind === 'new' ? target.selection.text : (stored?.text ?? '');
  const rect = target.kind === 'new' ? target.selection.rect : target.rect;
  const currentHue = stored ? highlightHue(stored.color) : null;

  const clearSelection = () => {
    if (target.kind !== 'new') return;
    // The listener goes first: emptying the selection must not dismiss the menu that follows it.
    cleanupRef.current?.();
    cleanupRef.current = null;
    try {
      target.selection.contents.window.getSelection()?.removeAllRanges();
    } catch {
      // the page is already gone
    }
  };

  const pick = (hue: string) => {
    if (target.kind === 'hl') {
      void store.updateHighlight(bookId, target.id, { color: hue }).catch((err) => console.error('[epub-reader] Recolour failed:', err));
      return;
    }
    const { cfiRange, text: selected, rect: at, contents } = target.selection;
    clearSelection();
    void store
      .addHighlight(bookId, { cfi_range: cfiRange, text: selected, color: hue, chapter: chapterFor(cfiRange) })
      .then((created) => setTarget({ kind: 'hl', id: created.id, rect: at, contents }))
      .catch((err) => {
        console.error('[epub-reader] Highlight failed:', err);
        dismiss();
      });
  };

  const copy = async () => {
    await copyText(text);
    clearSelection();
    dismiss();
  };

  const remove = () => {
    if (target.kind !== 'hl') return;
    void store.deleteHighlight(bookId, target.id).catch((err) => console.error('[epub-reader] Remove failed:', err));
    dismiss();
  };

  const startNote = () => {
    if (target.kind === 'new') {
      // A note belongs to a highlight: make it in the default colour, then open the editor on it.
      const { cfiRange, text: selected, rect: at, contents } = target.selection;
      clearSelection();
      void store
        .addHighlight(bookId, { cfi_range: cfiRange, text: selected, color: 'yellow', chapter: chapterFor(cfiRange) })
        .then((created) => {
          setTarget({ kind: 'hl', id: created.id, rect: at, contents });
          setDraft('');
          setNoteOpen(true);
        })
        .catch((err) => {
          console.error('[epub-reader] Highlight failed:', err);
          dismiss();
        });
      return;
    }
    setDraft(stored?.note ?? '');
    setNoteOpen(true);
  };

  const saveNote = () => {
    if (target.kind !== 'hl') return;
    const note = draft.trim();
    if (note !== (stored?.note ?? '')) {
      void store.updateHighlight(bookId, target.id, { note }).catch((err) => console.error('[epub-reader] Note failed:', err));
    }
    setNoteOpen(false);
  };

  // Docked in the reader's chrome, never over the text: at the capsule's place on desktop, at the foot on a phone; the Note and Look up
  // panels sit on the side of the screen away from the selection (a bottom sheet on the phone).
  const phone = window.matchMedia('(max-width: 639px)').matches;
  const edge = dockEdge(rect, phone ? 'bottom' : 'top', window.innerHeight, phone ? 52 : 46, 16);
  const side = panelSide(rect, window.innerWidth, 340);
  const term = lookupTerm(text);
  const hint = lookupHint(text);

  return {
    openHighlight,
    active: true,
    node: (
      <>
        <div className="fixed inset-0 z-[55]" data-testid="selection-scrim" onPointerDown={dismiss} />
        {lookupOpen ? (
          <LookupCard word={term} language={language} tone={toneStyle(tone)} dark={tone.dark} einkMode={einkMode} side={phone ? undefined : side} onClose={() => setLookupOpen(false)} />
        ) : noteOpen ? (
          <div
            className="ep-sel ep-note"
            role="dialog"
            aria-label="Note on this highlight"
            data-testid="note-editor"
            data-dark={tone.dark}
            data-eink={einkMode}
            data-dock={phone ? undefined : 'side'}
            data-side={phone ? undefined : side}
            style={toneStyle(tone)}
            onKeyDown={(event) => {
              event.stopPropagation();
              if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                event.preventDefault();
                saveNote();
              }
            }}
          >
            <blockquote>{text}</blockquote>
            <textarea
              aria-label="Note"
              placeholder="Add a note"
              rows={3}
              maxLength={2000}
              value={draft}
              autoFocus
              onChange={(event) => setDraft(event.target.value)}
            />
            <div className="row">
              <button type="button" className="copy" onClick={() => setNoteOpen(false)}>
                Cancel
              </button>
              <button type="button" className="copy go" onClick={saveNote}>
                Save note
              </button>
            </div>
          </div>
        ) : (
          <div
            className="ep-sel"
            role="toolbar"
            aria-label="Highlight"
            data-testid="selection-menu"
            data-dark={tone.dark}
            data-eink={einkMode}
            data-mode={target.kind}
            data-dock={edge}
            style={toneStyle(tone)}
            // Keep the selection while pressing here.
            onPointerDown={(event) => event.preventDefault()}
            onKeyDown={pressKeysStayHere}
          >
            {HIGHLIGHT_FAVOURITES.map((hue) => (
              <button key={hue} type="button" className="dot" aria-label={`Highlight ${hue}`} aria-pressed={currentHue === hue} title={hue} data-hue={hue} onClick={() => pick(hue)}>
                <i style={{ background: `var(--hue-${hue}-stroke)` }} />
              </button>
            ))}
            <span className="vs" />
            <button type="button" className="copy" data-testid="note-button" aria-label={stored?.note ? 'Edit note' : 'Add note'} onClick={startNote}>
              {stored?.note ? 'Edit note' : 'Note'}
            </button>
            <button
              type="button"
              className="copy"
              data-testid="lookup-button"
              aria-disabled={hint ? true : undefined}
              title={hint ?? undefined}
              onClick={() => (hint ? useToastsStore.getState().push({ message: hint, durationMs: 3000 }) : setLookupOpen(true))}
            >
              Look up
            </button>
            <button type="button" className="copy" onClick={() => void copy()}>
              Copy
            </button>
            {target.kind === 'hl' ? (
              <button type="button" className="copy rm" aria-label="Remove highlight" title="Remove highlight" onClick={remove}>
                <LineIcon name="trash" size={15} inherit />
              </button>
            ) : null}
          </div>
        )}
      </>
    ),
  };
}

// ---------------------------------------------------------------- capsule

export interface EpubCapsuleProps {
  visible: boolean;
  tone: ReaderTone;
  title: string;
  chapter: string;
  showToc: boolean;
  onToggleToc: () => void;
  showSearch: boolean;
  onToggleSearch: () => void;
  /** This page carries a bookmark; the ribbon button is pressed. */
  bookmarked: boolean;
  onToggleBookmark: () => void;
  showTypography: boolean;
  onToggleTypography: () => void;
  offline: { saving: boolean; pinned: boolean; auto: boolean; onToggle: () => void };
  onDownload: () => void;
  /** Pointer-down and click on Close share one handler (see useOverlayCloseInteraction). */
  onClose: () => void;
  /** Any touch of the capsule keeps it up a little longer. */
  onActivity: () => void;
  capRef?: Ref<HTMLDivElement>;
}

export function EpubCapsule({ visible, tone, title, chapter, showToc, onToggleToc, showSearch, onToggleSearch, bookmarked, onToggleBookmark, showTypography, onToggleTypography, offline, onDownload, onClose, onActivity, capRef }: EpubCapsuleProps) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [moreEl, setMoreEl] = useState<HTMLButtonElement | null>(null);
  // Folds by its own room: 1 drops the Contents label, 2 the title.
  const { ref: foldRef, fold } = useCapsuleFold(2, [title, chapter]);
  const setCapRef = useCallback(
    (el: HTMLDivElement | null) => {
      foldRef(el);
      if (typeof capRef === 'function') capRef(el);
      // eslint-disable-next-line react-hooks/immutability -- a ref callback is where a forwarded ref object is assigned
      else if (capRef) (capRef as MutableRefObject<HTMLDivElement | null>).current = el;
    },
    [foldRef, capRef],
  );

  // A hidden capsule has no open menu.
  if (!visible && menu) setMenu(null);

  const closeMenu = useCallback(() => setMenu(null), []);
  const openMore = () => {
    if (menu) {
      setMenu(null);
      return;
    }
    const rect = moreEl?.getBoundingClientRect();
    if (rect) setMenu({ x: rect.right - 284, y: rect.bottom + 6 });
  };

  const offlineLabel = offline.pinned ? 'Remove offline copy' : offline.auto ? 'Keep permanently offline' : 'Save for offline reading';

  return (
    <div
      ref={setCapRef}
      className="lh-capsule"
      role="toolbar"
      aria-label="Book controls"
      data-testid="reader-capsule"
      data-visible={visible}
      data-fold={fold}
      data-dark={tone.dark}
      style={toneStyle(tone)}
      onPointerDown={onActivity}
      onKeyDown={pressKeysStayHere}
    >
      <button type="button" className="qb" aria-label="Close reader" title="Close reader" onPointerDown={onClose} onClick={onClose}>
        <LineIcon name="close" size={18} inherit />
      </button>
      <span className="ep-title">
        <b>{title}</b>
        {chapter ? <span className="ch">{chapter}</span> : null}
      </span>
      <span className="vs" />
      <button type="button" className="qb" aria-pressed={showSearch} aria-label="Search in this book" title="Search in this book (/)" onClick={onToggleSearch}>
        <LineIcon name="search" size={18} inherit />
      </button>
      <button type="button" className="qb ep-bm" aria-pressed={bookmarked} aria-label={bookmarked ? 'Remove bookmark from this page' : 'Bookmark this page'} title={bookmarked ? 'Remove bookmark (B)' : 'Bookmark this page (B)'} onClick={onToggleBookmark}>
        <LineIcon name="bookmark" size={18} inherit />
      </button>
      <button type="button" className="qb" aria-pressed={showToc} aria-label="Contents" title="Table of contents" onClick={onToggleToc}>
        <LineIcon name="list" size={18} inherit />
        <span className="ep-lbl">Contents</span>
      </button>
      <button type="button" className="qb ep-aa" aria-pressed={showTypography} aria-label="Reading settings" title="Reading settings" onClick={onToggleTypography}>
        Aa
      </button>
      <button type="button" className="qb ep-off" data-state={offline.pinned ? 'saved' : offline.auto ? 'recent' : 'none'} aria-pressed={offline.pinned} aria-label={offlineLabel} title={offlineLabel} disabled={offline.saving} onClick={offline.onToggle}>
        {offline.saving ? <span className="lh-spin" aria-hidden="true" /> : <OfflineGlyph checked={offline.pinned} />}
      </button>
      <span className="vs" />
      <button ref={setMoreEl} type="button" className="qb" aria-label="More" title="More" aria-haspopup="menu" aria-expanded={menu !== null} onClick={openMore}>
        <LineIcon name="more" size={20} inherit />
      </button>

      {menu ? (
        <Menu
          nodes={[{ type: 'item', id: 'download', label: 'Download EPUB', icon: <LineIcon name="download" size={16} />, onSelect: onDownload }]}
          ariaLabel="More"
          x={menu.x}
          y={menu.y}
          restoreFocus={moreEl}
          toggleAnchor={moreEl}
          onClose={closeMenu}
        />
      ) : null}
    </div>
  );
}

/** The offline tray, with a tick once the copy is kept. */
function OfflineGlyph({ checked }: { checked: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
      <path d="M3.5 13.5h4.2l1.6 2.4h5.4l1.6-2.4h4.2v4.5a2.5 2.5 0 0 1-2.5 2.5H6a2.5 2.5 0 0 1-2.5-2.5Z" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      {checked ? (
        <path d="M8.6 7.6 11.2 10l4.2-4.6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      ) : (
        <path d="M12 3.5v8.5M8.6 8.8 12 12.2l3.4-3.4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      )}
    </svg>
  );
}

// ---------------------------------------------------------------- Contents card

export interface EpubContentsCardProps {
  tone: ReaderTone;
  book: Book;
  percentage: number;
  minutesLeftBook: number;
  items: ReadonlyArray<{ label: string; href: string }>;
  chapters: readonly ChapterStart[];
  currentLabel: string;
  /** Every highlight of the book; the card lists those of the current chapter. */
  highlights: BookHighlight[];
  chapterOf: (cfi: string) => number;
  pageOf: (cfi: string) => number | null;
  /** Bookmarks of the book, newest first. */
  bookmarks: BookBookmark[];
  onRemoveBookmark: (bookmark: BookBookmark) => void;
  onGo: (target: string) => void;
  onClose: () => void;
  currentRef?: (el: HTMLButtonElement | null) => void;
}

export function EpubContentsCard({ tone, book, percentage, minutesLeftBook, items, chapters, currentLabel, highlights: allHighlights, chapterOf, pageOf, bookmarks, onRemoveBookmark, onGo, onClose, currentRef }: EpubContentsCardProps) {
  const [tab, setTab] = useState<'chapters' | 'bookmarks'>('chapters');
  const labels = useMemo(() => items.map((i) => i.label), [items]);
  const current = currentChapterIndex(chapters, labels, percentage, currentLabel);
  const highlights = useMemo(
    () => (current < 0 ? [] : allHighlights.filter((h) => chapterOf(h.cfi_range) === current)),
    [allHighlights, chapterOf, current],
  );
  const meta = [book.author, `${Math.round(percentage * 100)}%`, minutesLeftBook > 0 ? `${formatDuration(minutesLeftBook)} left` : null].filter(Boolean).join(' · ');

  // Escape closes the card before it can close the reader.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      onClose();
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  return (
    <>
      <div className="fixed inset-0 z-30" onClick={onClose} />
      <div className="ep-toc" role="dialog" aria-label="Contents" data-testid="contents-card" data-dark={tone.dark} onKeyDown={pressKeysStayHere}>
        <div className="head">
          <div className="cv">
            <BookCover book={book} rounded="none" fallbackTitle={false} />
          </div>
          <div className="who">
            <b>{book.title}</b>
            <span>{meta}</span>
          </div>
        </div>
        <div className="tabs" role="tablist" aria-label="Contents">
          <button type="button" role="tab" id="ep-tab-chapters" aria-selected={tab === 'chapters'} aria-controls="ep-panel-chapters" onClick={() => setTab('chapters')}>
            Chapters
          </button>
          <button type="button" role="tab" id="ep-tab-bookmarks" aria-selected={tab === 'bookmarks'} aria-controls="ep-panel-bookmarks" data-testid="bookmarks-tab" onClick={() => setTab('bookmarks')}>
            Bookmarks{bookmarks.length > 0 ? <span className="n">{bookmarks.length}</span> : null}
          </button>
        </div>
        {tab === 'bookmarks' ? (
          <div className="list marks" role="tabpanel" id="ep-panel-bookmarks" aria-labelledby="ep-tab-bookmarks" data-testid="bookmarks-list">
            {bookmarks.length === 0 ? <p className="none">No bookmarks yet. Press B, or the ribbon in the controls, to mark a page.</p> : null}
            {bookmarks.map((b) => {
              const page = pageOf(b.cfi);
              return (
                <div key={b.id} className="bm" data-testid="bookmark">
                  <button type="button" className="go" onClick={() => onGo(b.cfi)}>
                    <span className="top">
                      <span className="chn">{b.chapter || 'Bookmark'}</span>
                      {page ? <span className="pn">p. {page}</span> : null}
                    </span>
                    {b.snippet ? <span className="sn">{b.snippet}</span> : null}
                  </button>
                  <button type="button" className="rm" aria-label={`Remove bookmark${b.chapter ? ` in ${b.chapter}` : ''}`} title="Remove bookmark" onClick={() => onRemoveBookmark(b)}>
                    <LineIcon name="close" size={14} inherit />
                  </button>
                </div>
              );
            })}
          </div>
        ) : (
          <>
        <div className="list" role="tabpanel" id="ep-panel-chapters" aria-labelledby="ep-tab-chapters">
          {items.length === 0 ? <p className="none">No table of contents.</p> : null}
          {items.map((item, i) => {
            const state = current >= 0 && i < current ? 'done' : i === current ? 'on' : 'next';
            const page = chapters[i]?.page;
            return (
              <button key={i} type="button" ref={i === current ? currentRef : undefined} className="ch" data-state={state} aria-current={i === current ? 'location' : undefined} onClick={() => onGo(item.href)}>
                <span className="lb">{i + 1} · {item.label}</span>
                {page ? <span className="pg">{page}</span> : null}
              </button>
            );
          })}
        </div>
        {highlights.length > 0 ? (
          <div className="hls" aria-label="Highlights in this chapter">
            <div className="kick">Highlights in this chapter</div>
            {highlights.map((h) => {
              const page = pageOf(h.cfi_range);
              return (
                <button key={h.id} type="button" className="hl" data-testid="contents-highlight" data-hue={highlightHue(h.color)} onClick={() => onGo(h.cfi_range)}>
                  <mark style={{ ['--hl' as string]: markColor(h.color) }}>{h.text}</mark>
                  {h.note ? <span className="note" data-testid="contents-highlight-note">{h.note}</span> : null}
                  {page ? <span className="pn">p. {page}</span> : null}
                </button>
              );
            })}
          </div>
        ) : null}
          </>
        )}
      </div>
    </>
  );
}

// ---------------------------------------------------------------- progress line

export interface EpubFooterProps {
  visible: boolean;
  tone: ReaderTone;
  /** Page number on the left ("142"), or the percentage while pages are not known. */
  label: string;
  current: number;
  min: number;
  total: number;
  ticks: number[];
  /** "12 min left in chapter" on the right. */
  rightLabel?: string;
  disabled: boolean;
  onSeek: (position: number) => void;
}

export function EpubFooter({ visible, tone, label, current, min, total, ticks, rightLabel, disabled, onSeek }: EpubFooterProps) {
  const span = Math.max(total - min, 1);
  const fraction = Math.min(Math.max((current - min) / span, 0), 1);
  return (
    <ReaderFooter
      visible={visible}
      tone={tone}
      label={label}
      rightLabel={rightLabel}
      fraction={fraction}
      ticks={ticks.map((t) => ({ key: t, fraction: t }))}
      onKeyDown={pressKeysStayHere}
    >
      <input
        type="range"
        aria-label="Position in the book"
        min={min}
        max={Math.max(total, min)}
        value={Math.min(Math.max(current, min), Math.max(total, min))}
        disabled={disabled}
        onChange={(event) => onSeek(parseInt(event.target.value, 10))}
      />
    </ReaderFooter>
  );
}
