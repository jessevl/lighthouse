/**
 * @file EditionView.tsx
 * @description Today's stage: the bar, one page of the edition exactly as big as the page box's content box (the page sits 20 px inside), the foot line with the section map, and edge arrows over the page. Nothing scrolls: the content box is measured, the grid comes from it and a resize re-flows from the first story of the current page. Sizes seen while a story is open or the shell's frame is easing (`isFrameMoving`) are held, and the last one is applied when that settles, so the pages re-flow once.
 * While the edition binds, the page box shows the bundle forming (BindingScene, after 400 ms) and the map is one grey line; the bar says what is happening. When it cannot bind offline, the empty state draws yesterday's bundle beside a dashed place for today's.
 * On the phone the header (with the date) and one row under the page (EditionFoot: Contents and the page number) take the place of the bar and the foot line, the page keeps a 12 px edge, and Contents is a sheet (ContentsSheet). The pages are the same templates on a smaller grid: a wider phone, such as an unfolded one, gets more columns.
 * It binds on mount (and on schedule: when the tab comes back, and at the next bind time), turns pages, jumps sections, hands a chosen story to `onOpen`, and ends on the end page. Pages are drawn by PageView.
 * Under e-ink it registers the paged surface and publishes "n / N", and turns instantly.
 * Used by: routes/_app (the list slot for mediaType 'today').
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { EmptyState } from '@/components/ui/EmptyState';
import { isFrameMoving, useFrameMoving } from '@/components/shell/frameMotion';
import { useIsMobile } from '@frameer/shell/useShellMode';
import { gridFor } from '@/lib/edition/grid';
import { MORE_TILE_ID } from '@/lib/edition/templates';
import { dateLabel, editionName } from '@/lib/edition/schedule';
import { nextBindTime, useEditionStore } from '@/stores/edition';
import { useEditionMenuStore } from '@/stores/editionMenu';
import { useEinkPagesStore } from '@/stores/einkPages';
import { useEntriesStore } from '@/stores/entries';
import { useSettingsStore } from '@/stores/settings';
import { BindingScene } from './BindingScene';
import { usePhoneHeader } from '@/components/shell/mobile/usePhoneHeader';
import { EditionBar } from './EditionBar';
import { ContentsSheet } from './ContentsSheet';
import { EditionFoot } from './EditionFoot';
import { EditionStrip } from './EditionStrip';
import { EndPage } from './EndPage';
import { PageView } from './PageView';
import { PhoneEndPage } from './PhoneEndPage';
import { pageGap, useEditionDrag } from './useEditionDrag';
import { useEditionKeys } from './useEditionKeys';
import './edition.css';
import './phonePages.css';

/** A resize is re-flowed this long after the last change. */
const RESIZE_DEBOUNCE_MS = 150;
/** The edge arrows show when the pointer is this close to that edge of the page box. */
const EDGE_NEAR_PX = 120;
/** The "new since" count is asked again this often while Today is on screen. */
const NEW_REFRESH_MS = 10 * 60_000;

const Chevron = ({ dir }: { dir: 'prev' | 'next' }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d={dir === 'prev' ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'} />
  </svg>
);

/** The page box's content box (inside the inset), whole pixels; null while it has no size. */
function contentSize(box: HTMLElement | null): { w: number; h: number } | null {
  if (!box) return null;
  const css = getComputedStyle(box);
  const w = Math.floor(box.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight));
  const h = Math.floor(box.clientHeight - parseFloat(css.paddingTop) - parseFloat(css.paddingBottom));
  return w > 0 && h > 0 ? { w, h } : null;
}

interface EditionViewProps {
  /** A story was chosen: the route opens it (and marks it read). */
  onOpen: (id: string) => void;
  /** "All feeds" in the end page's last line. */
  onOpenAll?: () => void;
}

export function EditionView({ onOpen, onOpenAll }: EditionViewProps) {
  const isMobile = useIsMobile();
  const phone = isMobile;
  const eink = useSettingsStore((s) => s.einkMode);
  const { binding, status, pages, page, sections, readIds, turn } = useEditionStore(
    useShallow((s) => ({ binding: s.binding, status: s.status, pages: s.pages, page: s.page, sections: s.sections, readIds: s.readIds, turn: s.turn })),
  );
  const storyOpen = useEntriesStore((s) => s.selectedEntry !== null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [showNumbers, setShowNumbers] = useState(false);
  // A story covers the stage, and the frame's columns ease when the sidebar docks or tucks: a size seen meanwhile waits until that is over, so the pages never re-flow under the reader or on every frame of the ease.
  const frameMoving = useFrameMoving();
  const storyOpenRef = useRef(storyOpen);
  const heldSize = useRef<{ w: number; h: number } | null>(null);

  // Bind on mount; statuses are asked of the server once for this visit.
  useEffect(() => {
    useEditionStore.setState({ staleStatus: true });
    void useEditionStore.getState().ensureBound();
  }, []);

  // The page box gives the grid. The first measure is immediate, the rest wait for the window to settle.
  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let first = true;
    const apply = (w: number, h: number) => {
      if (storyOpenRef.current || isFrameMoving()) {
        heldSize.current = { w, h };
        return;
      }
      setSize((prev) => (prev && prev.w === w && prev.h === h ? prev : { w, h }));
    };
    const observer = new ResizeObserver(([entry]) => {
      const w = Math.floor(entry.contentRect.width);
      const h = Math.floor(entry.contentRect.height);
      if (w <= 0 || h <= 0) return;
      if (first) {
        first = false;
        apply(w, h);
        return;
      }
      clearTimeout(timer);
      timer = setTimeout(() => apply(w, h), RESIZE_DEBOUNCE_MS);
    });
    observer.observe(box);
    return () => {
      clearTimeout(timer);
      observer.disconnect();
    };
  }, []);

  useEffect(() => {
    storyOpenRef.current = storyOpen;
    if (storyOpen || frameMoving || !heldSize.current) return;
    // The observer may not have reported the final size yet: read the content box now.
    const held = contentSize(boxRef.current) ?? heldSize.current;
    heldSize.current = null;
    setSize((prev) => (prev && prev.w === held.w && prev.h === held.h ? prev : held));
  }, [storyOpen, frameMoving]);

  // Lay the pages out for this stage: on mount, on a resize, and after a new bind.
  const boundAt = binding?.boundAt;
  useEffect(() => {
    if (!size || boundAt === undefined) return;
    void useEditionStore.getState().layout(gridFor(size.w, size.h, { phone }));
  }, [size, boundAt, phone]);

  const nextAt = useEditionStore((s) => s.meta?.nextBindAt);
  // The schedule: the tab comes back, and the next bind time the server gave (06:00, or 17:00 too with the evening edition). A new edition is offered, not swapped in.
  useEffect(() => {
    const check = () => void useEditionStore.getState().ensureBound({ underReader: true });
    const onVisible = () => {
      if (document.visibilityState === 'visible') check();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', check);
    // The server binds on the first ask after the time; a new answer moves the time on and re-arms this.
    const timer = nextAt ? setTimeout(check, Math.max(1000, nextAt - Date.now())) : undefined;
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', check);
      clearTimeout(timer);
    };
  }, [nextAt]);

  // "N new since" every 10 minutes while Today is on screen (each answer carries the count; an unchanged one is a 304).
  useEffect(() => {
    if (boundAt === undefined) return;
    const id = setInterval(() => void useEditionStore.getState().refreshNew(), NEW_REFRESH_MS);
    return () => clearInterval(id);
  }, [boundAt]);

  // What was read elsewhere (m, Mark all read, a feed view) shows as read here too.
  const entries = useEntriesStore((s) => s.entries);
  useEffect(() => {
    const read: string[] = [];
    for (const e of entries) if (e.status === 'read') read.push(e.id);
    if (read.length > 0) useEditionStore.getState().noteRead(read);
  }, [entries]);

  const here = pages[page];
  const ready = status === 'ready' && !!binding && pages.length > 0;
  // The phone header says "Today" and the edition's date, with no large title under it: the page gets that room.
  const date = ready ? dateLabel(binding.date) : '';
  usePhoneHeader({ title: editionName(binding?.kind), compact: true, actions: date ? <span className="ed-head-date" data-testid="edition-date">{date}</span> : undefined, actionsKey: date }, phone);

  // E-ink: "n / N" for the desktop's bar. The phone has the number in the row under the page.
  useEffect(() => {
    if (!eink || !ready || phone) return;
    useEinkPagesStore.getState().publish(page + 1, pages.length);
    return () => useEinkPagesStore.getState().clear();
  }, [eink, ready, phone, page, pages.length]);

  const onOpenStory = useCallback((id: string) => onOpen(id), [onOpen]);
  const onJumpSection = useCallback((id: string) => {
    if (id === MORE_TILE_ID) useEditionMenuStore.getState().setOpen(true);
    else useEditionStore.getState().jumpSection(id);
  }, []);

  const keysOn = ready && !storyOpen;
  const onBoxClick = useEditionKeys({ enabled: keysOn, onOpenStory, onShowNumbers: setShowNumbers });
  const trackRef = useRef<HTMLDivElement>(null);
  useEditionDrag({ boxRef, trackRef, enabled: keysOn, eink, phone });

  // Edge arrows: faint until the pointer is within 120 px of that edge.
  useEffect(() => {
    const box = boxRef.current;
    if (!box || phone) return;
    const move = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return;
      const rect = box.getBoundingClientRect();
      const edge = event.clientX - rect.left < EDGE_NEAR_PX ? 'prev' : rect.right - event.clientX < EDGE_NEAR_PX ? 'next' : '';
      if (edge) box.dataset.edge = edge;
      else delete box.dataset.edge;
    };
    const leave = () => delete box.dataset.edge;
    box.addEventListener('pointermove', move);
    box.addEventListener('pointerleave', leave);
    return () => {
      box.removeEventListener('pointermove', move);
      box.removeEventListener('pointerleave', leave);
    };
  }, [phone]);

  const empty = status === 'ready' && !!binding && binding.sections.length === 0;
  const offlineEmpty = status === 'offline-empty' && !binding;
  const grid = useEditionStore((s) => s.grid);
  const showPage = !!(here && grid && binding) && !offlineEmpty && !empty;
  const barState = offlineEmpty || empty ? 'plain' : ready ? 'ready' : 'binding';
  const gap = pageGap(phone);
  const edges = !phone && !eink && keysOn;

  return (
    <div className="ed-root" data-testid="edition" data-phone={phone ? 'true' : undefined} data-keys={showNumbers ? 'true' : undefined} data-page={page} data-pages={pages.length}>
      {/* The compact phone header draws no large title, so the screen's heading is here for assistive tech. */}
      {phone ? <h1 className="sr-only">{editionName(binding?.kind)}</h1> : null}
      {phone ? null : <EditionBar state={barState} />}
      {/* The page box is always there: its content box (inside its padding) is what the grid is made from. */}
      <div ref={boxRef} className="ed-pagebox" data-testid="edition-pagebox" onClick={onBoxClick}>
        {offlineEmpty ? (
          <div className="ed-empty" data-testid="edition-offline">
            <EmptyState kind="offline" scene="bindOffline" title="Today binds when you're back online">
              Your edition is bound from your unread stories. Next edition at {nextBindTime()}. Read later keeps what you saved on this device.
            </EmptyState>
          </div>
        ) : empty ? (
          <div className="ed-empty" data-testid="edition-empty">
            <EmptyState kind="caughtUp" scene="folded" title="That's today">
              Nothing unread to bind. Next edition at {nextBindTime()}.
            </EmptyState>
          </div>
        ) : showPage && here && grid && binding ? (
          // The strip: the page, and beside it its neighbours (inert, out of view) for a drag to bring in. Each keeps its key as it moves to the middle, so its pictures stay.
          <div ref={trackRef} className="ed-track">
            {[-1, 0, 1].map((side) => {
              const p = pages[page + side];
              if (!p || (side !== 0 && eink)) return null;
              if (side !== 0) {
                return (
                  <div key={p.index} className="ed-page" data-side={side < 0 ? 'prev' : 'next'} aria-hidden="true" inert style={{ transform: `translateX(calc(${side * 100}% + ${side * gap}px))` }}>
                    {p.kind === 'end' ? (
                      <div className="ed-end" />
                    ) : (
                      <PageView page={p} cards={binding.cards} grid={grid} sections={sections} readIds={readIds} showNumbers={false} onOpen={onOpenStory} onJumpSection={onJumpSection} neighbour />
                    )}
                  </div>
                );
              }
              return (
                <div key={p.index} className="ed-page" data-testid="edition-page-frame" data-turn={turn === 0 ? undefined : turn > 0 ? 'next' : 'back'} data-kind={p.kind}>
                  {p.kind === 'end' ? (
                    phone ? <PhoneEndPage /> : <EndPage onOpenAll={onOpenAll} />
                  ) : (
                    <PageView page={p} cards={binding.cards} grid={grid} sections={sections} readIds={readIds} showNumbers={showNumbers} onOpen={onOpenStory} onJumpSection={onJumpSection} />
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          // Binding: the bundle forming once it has taken a moment; the bar says what is happening.
          <BindingScene kind={binding?.kind ?? 'morning'} />
        )}
        {edges && showPage && page > 0 ? (
          <button type="button" className="ed-edge" data-side="prev" aria-label="Page back" onClick={() => useEditionStore.getState().turnBy(-1)}>
            <Chevron dir="prev" />
          </button>
        ) : null}
        {edges && showPage && page < pages.length - 1 ? (
          <button type="button" className="ed-edge" data-side="next" aria-label="Page forward" onClick={() => useEditionStore.getState().turnBy(1)}>
            <Chevron dir="next" />
          </button>
        ) : null}
      </div>
      {phone ? <EditionFoot state={barState} /> : ready ? <EditionStrip /> : barState === 'binding' ? <EditionStrip loading /> : null}
      {phone ? <ContentsSheet onOpen={onOpenStory} /> : null}
    </div>
  );
}
