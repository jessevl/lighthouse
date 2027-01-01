/**
 * @file Cover.tsx
 * @description Page one: the lead story on the left as a tile (picture with its headline over a scrim), and "In today's edition" ("In this edition" on a past issue) on the right as rows: a dot, the section's name, the count of its stories, and 1 to 3 of its first headlines (read ones dimmed; every section with pages is listed, read stories included), one Literata line each (never the lead again; how many fit is `lib/edition/coverRows`). On the phone the rows sit under the lead.
 * The binder places the rows as one slot (a block with no story); the rows share its height. When the sections do not all fit, the last row reads "N more sections" and opens the section menu (it jumps to `MORE_TILE_ID`). A row jumps to its section.
 * Under the rows sits "From your shelf": at most 3 tiles: the book you are reading (its real cover, "Reading · author · 42 %", then the title), On air, On screen (the show's artwork or the video's thumbnail, else the feed's pattern tile). It is dropped when the block is too short to keep its rows.
 * Above the rows, when Compass wrote it and not on the phone (there it is in Contents), the editor's note (components/edition/EditionAi): one or two short paragraphs about what is newsworthy today, each sentence followed by pills for the stories it cites. It comes before the shelf for room; when the whole note would leave the rows less than half their least (and never less than one bare row and "N more sections") it keeps its lead paragraph, then that paragraph's first whole sentences, with "Read on" after them, and when not even one fits it is left out (`lib/edition/note`). "Read on" opens the whole note in the block (it scrolls there; the rows and the shelf wait under "Show less"), so a note is never cut mid-thought.
 * Used by: components/edition/PageView.
 */
import { useState } from 'react';
import { BookCover } from '@/components/books/BookCover';
import { coverRows, headlinesOf, MORE_H, ROW_BASE } from '@/lib/edition/coverRows';
import { spanPx } from '@/lib/edition/grid';
import { mastheadLine } from '@/lib/edition/schedule';
import type { ShelfTile } from '@/lib/edition/shelf';
import { MORE_TILE_ID } from '@/lib/edition/templates';
import { useEditionStore } from '@/stores/edition';
import type { SectionSummary } from '@/lib/edition/types';
import { ShowArt } from '@/components/listen/ShowArt';
import { openShelfTile, useShelfTiles } from '../useShelf';
import { useEditorNote } from '@/hooks/useEditorNote';
import { noteFit } from '@/lib/edition/note';
import { EditorNote } from '../EditionAi';
import { placement, readingTotal, StoryPanel, useSectionVars, type TemplateProps } from './parts';

/** What the block spends besides its rows: the heading (32), the block's padding (2 x 12) and its border (2 x 1). */
const BLOCK_CHROME = 32 + 2 * 12 + 2;

/** The shelf's heading and one tile (48 px and a 4 px gap); the section rows keep at least MIN_ROWS_H. */
const SHELF_HEAD_H = 24;
const SHELF_TILE_H = 52;
/** The book's tile is taller: its cover is 40 x 56. */
const SHELF_BOOK_H = 68;
const tileHeight = (t: ShelfTile): number => (t.kind === 'book' ? SHELF_BOOK_H : SHELF_TILE_H);
const MIN_ROWS_H = 120;
/** The block's padding left and right: the note's column is the block's width less this. */
const BLOCK_PAD_X = 2 * 14;
/** The note's own padding left and right (the AI mark's block). */
const NOTE_PAD_X = 2 * 14;

/** On air: the show's artwork; On screen: the video's thumbnail, else the channel's art. Both fall back to the feed's pattern tile (ShowArt). */
function ShelfArt({ tile }: { tile: ShelfTile }) {
  const entry = tile.entry;
  const [broken, setBroken] = useState(false);
  const thumb = tile.kind === 'screen' && !broken ? entry?.image_url : null;
  if (thumb) return <img src={thumb} alt="" decoding="async" loading="lazy" draggable={false} onError={() => setBroken(true)} />;
  return <ShowArt feed={entry?.feed} size={40} radius={0} />;
}

function ShelfRow({ tile }: { tile: ShelfTile }) {
  return (
    <li>
      <button type="button" className="ed-shelf-tile" data-kind={tile.kind} data-testid="edition-shelf-tile" onClick={() => openShelfTile(tile)}>
        <span className="ed-shelf-cover" aria-hidden="true">
          {tile.book ? <BookCover book={tile.book} rounded="none" fallbackTitle={false} /> : tile.entry ? <ShelfArt tile={tile} /> : null}
        </span>
        <span className="ed-shelf-text">
          <span className="ed-shelf-label">
            {tile.label}
            {tile.sub ? <span className="ed-shelf-sub"> · {tile.sub}</span> : null}
          </span>
          <span className="ed-shelf-name">{tile.text}</span>
        </span>
      </button>
    </li>
  );
}

function SectionRow({ summary, lines, wrap, onJump }: { summary: SectionSummary; lines: number; wrap: boolean; onJump(id: string): void }) {
  const vars = useSectionVars(summary);
  return (
    <li className="ed-row-item">
      <button type="button" className="ed-row" data-section-id={summary.id} data-wrap={wrap ? 'true' : undefined} style={vars} onClick={() => onJump(summary.id)}>
        <span className="ed-row-name">
          <span className="ed-dot" aria-hidden="true" />
          <span className="ed-row-title">{summary.title}</span>
          <span className="ed-row-count">{summary.count}</span>
        </span>
        {lines > 0 && (
          <span className="ed-row-hls">
            {headlinesOf(summary).slice(0, lines).map((t, i) => (
              <span key={i} className="ed-row-hl" data-read={summary.headlinesRead?.[i] ? 'true' : undefined}>
                {t}
              </span>
            ))}
          </span>
        )}
      </button>
    </li>
  );
}

export function Cover({ page, cards, grid, sections, readIds, onOpen, onJumpSection }: TemplateProps) {
  // A past issue is not today's.
  const kind = useEditionStore((s) => s.binding?.kind);
  const pastIssue = useEditionStore((s) => s.issue) !== null;
  const heading = !pastIssue ? mastheadLine(kind) : 'In this edition';
  const shelf = useShelfTiles(!pastIssue);
  // On the phone the note is in Contents (ContentsSheet), so the cover's small block keeps its rows.
  const editorNote = useEditorNote();
  const note = grid.phone ? null : editorNote;
  const [noteOpen, setNoteOpen] = useState(false);
  const lead = page.slots.find((s) => s.role === 'lead' && s.storyId !== null);
  const block = page.slots.find((s) => s.storyId === null);
  // Every section with pages stays listed, read stories included: the paper keeps what you read.
  const live = sections;
  const stories = live.reduce((n, s) => n + s.count, 0);
  const minutes = Object.values(cards).reduce((n, c) => n + c.minutes, 0);
  const leadCard = lead ? cards[lead.storyId as string] : undefined;

  let shown = live.map((summary) => ({ summary, lines: Math.min(1, headlinesOf(summary).length), wrap: false }));
  let more = 0;
  let tiles: ShelfTile[] = [];
  let noteSentences = 0;
  let noteShort = false;
  if (block && note && noteOpen) {
    // The whole note takes the block (and scrolls in it) until "Show less".
    noteSentences = note.lines.length;
    shown = [];
  } else if (block) {
    const box = spanPx(grid, block.colSpan, block.rowSpan);
    let room = box.h - BLOCK_CHROME;
    if (note) {
      // The rows keep at least one bare row and "N more sections", so none is cut by the block's edge.
      const fit = noteFit(note.lines, box.w - BLOCK_PAD_X - NOTE_PAD_X, room, Math.max(MIN_ROWS_H / 2, ROW_BASE + MORE_H));
      noteSentences = fit.sentences;
      noteShort = fit.sentences > 0 && fit.sentences < note.lines.length;
      room -= fit.height;
    }
    // The shelf only takes what the section rows can spare.
    if (!pastIssue && shelf.length > 0) {
      const want = SHELF_HEAD_H + shelf.reduce((h, t) => h + tileHeight(t), 0);
      if (room - want >= MIN_ROWS_H) {
        tiles = shelf;
        room -= want;
      }
    }
    const chosen = coverRows(live, room);
    // Two-line headlines are for the desktop cover; the phone's rows stay one line.
    shown = grid.phone ? chosen.rows.map((r) => ({ ...r, wrap: false })) : chosen.rows;
    more = chosen.more;
  }
  return (
    <>
      {lead && leadCard && <StoryPanel slot={lead} card={leadCard} grid={grid} read={readIds.has(leadCard.id)} onOpen={onOpen} layout="overlay" prefix="Top story" className="ed-cover-lead" />}
      {block && (
        <section className="ed-edition" data-slot style={placement(block)} aria-label={heading}>
          <header className="ed-edition-head">
            <b>{heading}</b>
            <span>
              {stories} {stories === 1 ? 'story' : 'stories'} &middot; {readingTotal(minutes)}
            </span>
          </header>
          {noteSentences > 0 && note ? (
            <EditorNote
              lines={note.lines.slice(0, noteSentences)}
              model={note.model}
              cards={cards}
              onOpen={onOpen}
              toggle={noteOpen ? 'less' : noteShort ? 'more' : undefined}
              onToggle={() => setNoteOpen(!noteOpen)}
            />
          ) : null}
          <ul className="ed-rows" hidden={shown.length === 0 && more === 0}>
            {shown.map((r) => (
              <SectionRow key={r.summary.id} summary={r.summary} lines={r.lines} wrap={r.wrap} onJump={onJumpSection} />
            ))}
            {more > 0 && (
              <li className="ed-row-item" data-more>
                <button type="button" className="ed-row ed-row-more" data-section-id={MORE_TILE_ID} onClick={() => onJumpSection(MORE_TILE_ID)}>
                  {more} more {more === 1 ? 'section' : 'sections'}
                </button>
              </li>
            )}
          </ul>
          {tiles.length > 0 && (
            <div className="ed-shelf" data-testid="edition-shelf">
              <b>From your shelf</b>
              <ul>
                {tiles.map((t) => (
                  <ShelfRow key={t.id} tile={t} />
                ))}
              </ul>
            </div>
          )}
        </section>
      )}
    </>
  );
}
