/**
 * @file useArticleHighlights.tsx
 * @description Highlights and notes in a story, for the scrolling and the paged reader alike (both render ArticleContent). Draws the story's highlights on its text (lib/article-anchor), re-anchors them by their quote when the HTML changed, and opens the menu: the six hues of the books menu plus Note, Look up, Copy and Share on a selection (the pointer's release, or the keyboard's shift+arrows, shows it at once; on a phone it follows the native selection handles), docked in the reader's foot line so it never covers text, and the same menu with Remove on a tap of a highlight. Note and Look up open as a side panel on the side away from the selection, or as a bottom sheet on the phone. A highlight whose request waits in the offline queue says "Waiting to sync".
 * Used by: ArticleContent.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { useIsMobile } from '@frameer/shell/useShellMode';
import { LineIcon } from '@/icons/LineIcon';
import { PhoneSheet } from '@/components/shell/mobile/PhoneSheet';
import { usePendingKeep } from '@/hooks/usePendingKeep';
import { anchorFromRange, paintHighlights, rangeOfOffsets as rangeOf, type Anchor } from '@/lib/article-anchor';
import { HIGHLIGHT_FAVOURITES, highlightHue } from '@/lib/book-highlights';
import { LookupCard } from '@/components/books/LookupCard';
import { useSettingsStore } from '@/stores/settings';
import { lookupHint, lookupTerm, panelSide } from '@/lib/selection-dock';
import { useArticleHighlightsStore } from '@/stores/articleHighlights';
import { useToastsStore } from '@/stores/toasts';
import type { Entry, EntryHighlight } from '@/types/api';
import './article-highlights.css';

interface Rect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

type Target = { kind: 'new'; anchor: Anchor; rect: Rect } | { kind: 'hl'; id: string; rect: Rect };

const NONE: EntryHighlight[] = [];

const say = (message: string) => useToastsStore.getState().push({ message, durationMs: 3000 });

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

const rectOf = (r: DOMRect): Rect => ({ left: r.left, right: r.right, top: r.top, bottom: r.bottom });

/** The first line of a range or element, where the menu points. */
function firstLine(source: Range | Element): Rect {
  const rects = source.getClientRects();
  return rectOf(rects.length > 0 ? rects[0] : source.getBoundingClientRect());
}

/** The marks of a highlight: the first one is where the menu opens. */
function markOf(root: Element, id: string): Element | null {
  return root.querySelector(`mark.lh-hl[data-hl="${CSS.escape(id)}"]`);
}

export function useArticleHighlights(entry: Entry, rootRef: RefObject<HTMLElement | null>, html: string): ReactNode {
  const entryId = entry.id;
  const highlights = useArticleHighlightsStore((s) => s.byEntry[entryId]) ?? NONE;
  const isPhone = useIsMobile();
  const pending = usePendingKeep();
  const [target, setTarget] = useState<Target | null>(null);
  const [noteOpen, setNoteOpen] = useState(false);
  const [lookupOpen, setLookupOpen] = useState(false);
  const einkMode = useSettingsStore((s) => s.einkMode);
  const [draft, setDraft] = useState('');
  const targetRef = useRef<Target | null>(null);
  useEffect(() => {
    targetRef.current = target;
  }, [target]);

  const dismiss = useCallback(() => {
    setTarget(null);
    setNoteOpen(false);
    setLookupOpen(false);
  }, []);

  useEffect(() => {
    void useArticleHighlightsStore.getState().fetchForEntry(entryId);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- another story: its menu goes
    dismiss();
  }, [entryId, dismiss]);

  // Draw the highlights; a story whose text changed finds them again by their quote and tells the server where they went.
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const { moved } = paintHighlights(root, highlights);
    // Opened from the Commonplace: bring the passage to the middle.
    const focus = useArticleHighlightsStore.getState().focus;
    if (focus?.entryId === entryId) {
      const mark = markOf(root, focus.id);
      if (mark) {
        mark.scrollIntoView({ block: 'center' });
        useArticleHighlightsStore.getState().setFocus(null);
      }
    }
    const store = useArticleHighlightsStore.getState();
    for (const h of moved) {
      const paragraph = anchorFromRange(root, rangeOf(root, h.start, h.end))?.paragraph ?? 0;
      store.move(entryId, h.id, { paragraph, start: h.start, end: h.end });
    }
  }, [highlights, html, entryId, rootRef]);

  // A selection in the story opens the menu.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    let timer = 0;
    const check = () => {
      const sel = document.getSelection();
      if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return;
      const range = sel.getRangeAt(0);
      if (!root.contains(range.commonAncestorContainer)) return;
      const anchor = anchorFromRange(root, range);
      if (!anchor) return;
      setNoteOpen(false);
      setLookupOpen(false);
      setTarget({ kind: 'new', anchor, rect: firstLine(range) });
    };
    const onPointerUp = (event: PointerEvent) => {
      // A mouse or pen ends a selection at its release; a finger moves the native handles, which selectionchange follows.
      if (event.pointerType !== 'touch') window.setTimeout(check, 0);
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.shiftKey || event.key === 'Shift') check();
    };
    const onSelectionChange = () => {
      window.clearTimeout(timer);
      const sel = document.getSelection();
      if (!sel || sel.isCollapsed) {
        if (targetRef.current?.kind === 'new') dismiss();
        return;
      }
      if (isPhone) timer = window.setTimeout(check, 60);
    };
    const onClick = (event: MouseEvent) => {
      const el = event.target instanceof Element ? event.target : null;
      const mark = el?.closest('mark.lh-hl');
      if (!mark || !(mark instanceof HTMLElement) || !document.getSelection()?.isCollapsed) return;
      openMark(mark);
    };
    const openMark = (mark: HTMLElement) => {
      const id = mark.dataset.hl;
      if (!id) return;
      setNoteOpen(false);
      setLookupOpen(false);
      setTarget({ kind: 'hl', id, rect: firstLine(mark) });
    };
    const onKeyDown = (event: KeyboardEvent) => {
      const el = event.target instanceof HTMLElement ? event.target : null;
      if (el?.matches('mark.lh-hl') && (event.key === 'Enter' || event.key === ' ')) {
        event.preventDefault();
        openMark(el);
      }
    };
    document.addEventListener('pointerup', onPointerUp);
    document.addEventListener('keyup', onKeyUp);
    document.addEventListener('selectionchange', onSelectionChange);
    root.addEventListener('click', onClick);
    root.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('pointerup', onPointerUp);
      document.removeEventListener('keyup', onKeyUp);
      document.removeEventListener('selectionchange', onSelectionChange);
      root.removeEventListener('click', onClick);
      root.removeEventListener('keydown', onKeyDown);
    };
  }, [rootRef, isPhone, dismiss]);

  // Escape closes the note, then the menu; the menu follows its text when the page scrolls.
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
    const follow = () => {
      const root = rootRef.current;
      const t = targetRef.current;
      if (!root || !t) return;
      if (t.kind === 'hl') {
        const mark = markOf(root, t.id);
        if (mark) setTarget({ ...t, rect: firstLine(mark) });
        return;
      }
      const range = rangeOf(root, t.anchor.start, t.anchor.end);
      setTarget({ ...t, rect: firstLine(range) });
    };
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('scroll', follow, true);
    window.addEventListener('resize', follow);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('scroll', follow, true);
      window.removeEventListener('resize', follow);
    };
  }, [open, noteOpen, lookupOpen, dismiss, rootRef]);

  if (!target) return null;
  const store = useArticleHighlightsStore.getState();
  const stored = target.kind === 'hl' ? highlights.find((h) => h.id === target.id) : undefined;
  if (target.kind === 'hl' && !stored) return null;
  const text = target.kind === 'new' ? target.anchor.text : (stored?.text ?? '');
  const currentHue = stored ? highlightHue(stored.color) : null;
  const waiting = stored ? pending.has(stored.id) : false;

  const clearSelection = () => document.getSelection()?.removeAllRanges();

  const make = (hue: string, note = ''): EntryHighlight | null => {
    if (target.kind !== 'new') return null;
    clearSelection();
    const created = store.add(entry, target.anchor, hue, note);
    setTarget({ kind: 'hl', id: created.id, rect: target.rect });
    return created;
  };
  const pick = (hue: string) => {
    if (target.kind === 'hl') store.update(entryId, target.id, { color: hue });
    else make(hue);
  };
  const startNote = () => {
    if (target.kind === 'new') {
      make('yellow');
      setDraft('');
    } else {
      setDraft(stored?.note ?? '');
    }
    setNoteOpen(true);
  };
  const saveNote = () => {
    if (target.kind !== 'hl') return;
    const note = draft.trim();
    if (note !== (stored?.note ?? '')) store.update(entryId, target.id, { note });
    setNoteOpen(false);
  };
  const copy = async () => {
    say((await copyText(text)) ? 'Copied' : 'Could not copy');
    if (target.kind === 'new') clearSelection();
    dismiss();
  };
  const share = async () => {
    const quote = `“${text.replace(/\s+/g, ' ').trim()}”`;
    try {
      if (typeof navigator.share === 'function') await navigator.share({ title: entry.title, text: quote, url: entry.url });
      else say((await copyText(`${quote}\n${entry.title}\n${entry.url}`)) ? 'Copied with the link' : 'Could not copy');
    } catch {
      // the share sheet was closed
    }
    if (target.kind === 'new') clearSelection();
    dismiss();
  };
  const remove = () => {
    if (target.kind !== 'hl') return;
    store.remove(entryId, target.id);
    dismiss();
  };

  // Docked in the reader's own chrome, never over the text: at the foot line of the reader pane (on a phone, the foot of the screen); the
  // Note and Look up panels go to the side of the screen away from the selection (a bottom sheet on the phone).
  const foot = document.querySelector('.rf-foot')?.getBoundingClientRect();
  const dock: CSSProperties = foot && foot.height > 0
    ? { left: Math.min(Math.max((foot.left + foot.right) / 2, 8), window.innerWidth - 8), bottom: Math.max(window.innerHeight - foot.bottom + 4, 4) }
    : { left: window.innerWidth / 2, bottom: 10 };
  const side = panelSide(target.rect, window.innerWidth, 340);
  const hint = lookupHint(text);
  const lookup = () => (hint ? say(hint) : setLookupOpen(true));

  const noteEditor = (
    <div className="lh-ahl-note" data-testid="article-note-editor" onKeyDown={(event) => {
      event.stopPropagation();
      if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        saveNote();
      }
    }}>
      <blockquote>{text}</blockquote>
      <textarea aria-label="Note" placeholder="Add a note" rows={3} maxLength={2000} value={draft} autoFocus onChange={(event) => setDraft(event.target.value)} />
      <div className="row">
        <button type="button" className="lh-ahl-btn" onClick={() => setNoteOpen(false)}>
          Cancel
        </button>
        <button type="button" className="lh-ahl-btn go" data-testid="save-article-note" onClick={saveNote}>
          Save note
        </button>
      </div>
    </div>
  );

  return createPortal(
    <>
      {target.kind === 'hl' || noteOpen || lookupOpen ? <div className="lh-ahl-scrim" data-testid="article-selection-scrim" onPointerDown={dismiss} /> : null}
      {noteOpen && !isPhone ? (
        <div className="lh-ahl lh-ahl-pop" role="dialog" aria-label="Note on this highlight" data-dock="side" data-side={side}>
          {noteEditor}
        </div>
      ) : null}
      {noteOpen && isPhone ? (
        <PhoneSheet open onClose={() => setNoteOpen(false)} label="Note on this highlight">
          {noteEditor}
        </PhoneSheet>
      ) : null}
      {lookupOpen ? (
        <LookupCard word={lookupTerm(text)} language="en" tone={{}} dark={document.documentElement.classList.contains('dark')} einkMode={einkMode} side={isPhone ? undefined : side} onClose={() => setLookupOpen(false)} />
      ) : null}
      {!noteOpen && !lookupOpen ? (
        <div
          className="lh-ahl"
          role="toolbar"
          aria-label="Highlight"
          data-testid="article-highlight-menu"
          data-mode={target.kind}
          data-phone={isPhone ? 'true' : undefined}
          data-dock="foot"
          style={dock}
          // Keep the selection while pressing here.
          onPointerDown={(event) => event.preventDefault()}
        >
          {HIGHLIGHT_FAVOURITES.map((hue) => (
            <button key={hue} type="button" className="dot" aria-label={`Highlight ${hue}`} aria-pressed={currentHue === hue} title={hue} data-hue={hue} onClick={() => pick(hue)}>
              <i style={{ background: `var(--hue-${hue}-stroke)` }} />
            </button>
          ))}
          <span className="vs" />
          <button type="button" className="txt" data-testid="article-note-button" aria-label={stored?.note ? 'Edit note' : 'Add note'} onClick={startNote}>
            {stored?.note ? 'Edit note' : 'Note'}
          </button>
          <button type="button" className="txt" data-testid="article-lookup-button" aria-disabled={hint ? true : undefined} title={hint ?? undefined} onClick={lookup}>
            Look up
          </button>
          <button type="button" className="txt" onClick={() => void copy()}>
            Copy
          </button>
          <button type="button" className="txt" onClick={() => void share()}>
            Share
          </button>
          {target.kind === 'hl' ? (
            <button type="button" className="txt rm" aria-label="Remove highlight" title="Remove highlight" onClick={remove}>
              <LineIcon name="trash" size={15} inherit />
            </button>
          ) : null}
          {waiting ? <span className="wait">Waiting to sync</span> : null}
        </div>
      ) : null}
    </>,
    document.body,
  );
}
