/**
 * @file Opener.tsx
 * @description A section's first page when it has five stories or more: a short rule in the section's hue, "Section k of N" as a kicker, the name in Geist 700 ink (40 to 72 px by fit), one Literata line directly under the name ("5 stories, about 34 minutes, from A, B, C and 2 more"), then the section's first stories as ordinary tiles. The head clips (`overflow: hidden`) so text can never reach the tiles; the name's size is fitted to the box really available (measured, shrinking to a 24 px floor) and the summary line is clamped to 2 lines. The head is sized to its content and the height it leaves spare is shared evenly between the tile rows under it (each row reaches up and grows by the same amount, so no tile is taller than the next). The teasers are the stories the next pages do not repeat. No tinted wall, no mono.
 * On the phone (two columns) the head is the section band instead (templates/Band, SectionBand): a display-size name has no room there. The band is shorter than its row, and the tile rows share what it leaves; a mostly text section's stories are the phone's list under it (templates/PhoneList), reaching up into that room.
 * When none of the stories placed on the page has a photo, a folder's section shows its object large in the head, on the section's hue, to the right of the name; the head then keeps its whole box and the name is fitted to the width left of the object. Every other opener is as it was.
 * Used by: components/edition/PageView.
 */
/* eslint-disable react-refresh/only-export-components -- displaySize and summaryLine are pure rules the opener tests and other templates import from here (hot reload falls back to a full reload) */
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import { spanPx } from '@/lib/edition/grid';
import { wrapLines } from '@/lib/edition/fit';
import type { EditionSection, SectionSummary } from '@/lib/edition/types';
import { useEditionStore } from '@/stores/edition';
import { OPENER_ART_GAP, OpenerArt, openerArtWidth, wantsOpenerArt } from '../OpenerArt';
import { SECTION_BAND_PX, SectionBand } from './Band';
import { PhoneList } from './PhoneList';
import { placement, StoryPanel, useSectionVars, type TemplateProps } from './parts';

/** The biggest size, in px, at which `text` fits the box with no word broken (the name is display type, so it may exceed the headline range). */
export function displaySize(text: string, widthPx: number, heightPx: number, min = 24, max = 72): number {
  const longest = text.split(/\s+/).reduce((n, w) => Math.max(n, w.length), 1);
  for (let px = max; px >= min; px -= 2) {
    if (longest * px * 0.62 > widthPx) continue;
    if (wrapLines(text, widthPx, px) * px * 1.05 + px * 0.1 <= heightPx) return px;
  }
  return min;
}

/** Padding of the head and the room its fixed lines take (rule, kicker, summary line and their gaps). */
const HEAD_PAD = 4;
const HEAD_FIXED = 4 + 14 + 3 * 8;
/** The summary line's line height and the most lines it takes. */
const LINE_H = 22;
const LINE_MAX = 2;
/** The smallest size the name shrinks to. */
const NAME_MIN = 24;

/** "5 stories, about 34 minutes, from A, B, C and 2 more". */
export function summaryLine(summary: SectionSummary | undefined): string {
  if (!summary) return '';
  const n = summary.count;
  const parts = [`${n} ${n === 1 ? 'story' : 'stories'}`];
  if (summary.minutes) parts.push(`about ${Math.max(1, Math.round(summary.minutes))} minutes`);
  const feeds = summary.feeds ?? [];
  if (feeds.length) {
    const named = feeds.slice(0, 3);
    const rest = feeds.length - named.length;
    const list = rest > 0 ? `${named.join(', ')} and ${rest} more` : named.length > 1 ? `${named.slice(0, -1).join(', ')} and ${named[named.length - 1]}` : named[0];
    parts.push(`from ${list}`);
  }
  return parts.join(', ');
}

export function Opener({ page, cards, grid, sections, readIds, onOpen }: TemplateProps) {
  const head = page.slots.find((s) => s.storyId === null);
  const summary = sections.find((s) => s.id === page.sectionId);
  const vars = useSectionVars(summary);
  const teasers = page.slots.filter((s) => s.storyId !== null);
  const at = sections.findIndex((s) => s.id === page.sectionId);
  const headRef = useRef<HTMLDivElement>(null);
  const line = summaryLine(summary);
  // The height the head's content really takes (its last line's bottom plus padding), measured so the estimate of the font never leaves a gap.
  const [used, setUsed] = useState<number | null>(null);
  const box = head ? spanPx(grid, head.colSpan, head.rowSpan) : null;
  const storeSections = useEditionStore((s) => s.binding?.sections);
  const withArt = wantsOpenerArt(summary?.kind, teasers.map((t) => cards[t.storyId as string]), box);
  const artW = box && withArt ? openerArtWidth(box.w, box.h) : 0;
  const textW = box ? box.w - (withArt ? artW + OPENER_ART_GAP : 0) : 0;
  const title = summary?.title ?? '';
  // The estimate leaves room for the summary line as it will wrap (1 or 2 lines); the measure below corrects what the estimate got wrong.
  const lineRows = box ? Math.min(LINE_MAX, wrapLines(line, textW - 2 * HEAD_PAD, 14)) : 1;
  let est = NAME_MIN;
  if (box) est = displaySize(title, textW - 2 * HEAD_PAD, box.h - 2 * HEAD_PAD - HEAD_FIXED - lineRows * LINE_H);
  // A cap found by measuring (the name really wrapped more than estimated); it applies only to the inputs it was found for.
  const fitKey = `${title}|${line}|${box?.w}|${box?.h}|${artW}`;
  const [cap, setCap] = useState<{ key: string; size: number } | null>(null);
  const size = cap && cap.key === fitKey ? Math.min(est, cap.size) : est;
  // The latest box and size are read without becoming dependencies: the measure re-runs when the fit inputs change.
  const measure = useEffectEvent(() => {
    const el = headRef.current;
    const last = el?.lastElementChild as HTMLElement | null | undefined;
    if (!el || !last || !box) return;
    const needed = last.offsetTop + last.offsetHeight + HEAD_PAD;
    // The name is too big for the box really available: take it down a step until the content fits.
    if (needed > box.h + 0.5 && size > NAME_MIN) setCap({ key: fitKey, size: size - 2 });
    else setUsed(Math.min(needed, box.h));
  });
  useLayoutEffect(() => measure(), [size, fitKey]);
  useEffect(() => {
    void document.fonts?.ready.then(() => measure());
  }, [size, fitKey]);
  const banded = !!grid.phone && grid.cols < 3;
  // A mostly text section's stories are a list under the band (lib/edition/templates, openerTake).
  const listed = banded && teasers.length > 0 && teasers.every((s) => s.role === 'item');
  const spare = box && banded ? Math.max(0, Math.floor(box.h - SECTION_BAND_PX)) : box && used !== null && !withArt ? Math.max(0, Math.floor(box.h - used)) : 0;
  const headH = box ? box.h - spare : undefined;
  // The tile rows under the head share the height it does not use: row r of n reaches up by spare * (n - r) / n and ends spare * (n - r - 1) / n higher, so every row grows by spare / n.
  const tileRows = [...new Set(teasers.map((s) => s.row))].sort((a, b) => a - b);
  const n = tileRows.length;
  const reach = (r: number) => Math.round((spare * (n - r)) / n);
  return (
    <>
      {head && banded && <SectionBand summary={summary} page={page} cards={cards} style={{ ...placement(head), ...vars, alignSelf: 'start' }} as="head" />}
      {listed && <PhoneList page={page} cards={cards} grid={grid} readIds={readIds} onOpen={onOpen} fromRow={(head?.rowSpan ?? 1) + 1} lift={spare} />}
      {head && !banded && (
        <div ref={headRef} className="ed-opener-head" data-slot data-section-id={page.sectionId ?? undefined} style={{ ...placement(head), ...vars, alignSelf: 'start', height: headH, paddingRight: withArt ? artW + OPENER_ART_GAP : undefined }}>
          {/* First, so the measured last child stays the summary line. */}
          {withArt && summary && <OpenerArt section={summary} page={page} cards={cards} sections={ownSections(storeSections, summary, teasers)} width={artW} />}
          <span className="ed-rule" aria-hidden="true" />
          <span className="ed-src">{at >= 0 ? `Section ${at + 1} of ${sections.length}` : 'Section'}</span>
          <h2 className="ed-opener-name" style={{ fontSize: size }}>
            {summary?.title ?? ''}
          </h2>
          <p className="ed-opener-line">{line}</p>
        </div>
      )}
      {!listed && teasers.map((slot) => {
        const card = cards[slot.storyId as string];
        return card ? <StoryPanel key={slot.storyId} slot={slot} card={card} grid={grid} read={readIds.has(card.id)} onOpen={onOpen} layout="stack" dek={!!grid.phone} lift={reach(tileRows.indexOf(slot.row))} trim={reach(tileRows.indexOf(slot.row) + 1)} /> : null;
      })}
    </>
  );
}

/** The edition's sections, or (the dev gallery has none in the store) this section with the stories placed on its page. */
function ownSections(stored: readonly EditionSection[] | undefined, summary: SectionSummary, teasers: readonly { storyId: string | null }[]): readonly EditionSection[] {
  if (stored?.some((s) => s.id === summary.id)) return stored;
  return [{ id: summary.id, kind: summary.kind, title: summary.title, folderId: summary.folderId, storyIds: teasers.flatMap((t) => (t.storyId === null ? [] : [t.storyId])) }];
}
