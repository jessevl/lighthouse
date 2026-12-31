/**
 * @file Briefing.tsx
 * @description Briefing: the short and the picture-less as a numbered list, one headline each with its source and minutes. The numbers always show (they are the keys; Geist, tabular), and the list is two or three columns on a wide grid. Items sit at the top of their cells; where a cell is tall (a big stage, few items) the item shows its excerpt under the headline instead of leaving the cell empty. A page with fewer stories than a Briefing holds (a section's last few) draws them as picture tiles (stack panels) filling their cells.
 * On the phone a Briefing is one list filling the page (templates/PhoneList).
 * Used by: components/edition/PageView.
 */
import { DEK_LINE_HEIGHT, fitSlot, TITLE_LINE_HEIGHT, wrapLines } from '@/lib/edition/fit';
import { spanPx } from '@/lib/edition/grid';
import { PhoneList } from './PhoneList';
import { Dek, kickerText, placement, ReadMark, Headline, StoryPanel, type TemplateProps } from './parts';

/** The item's padding (top and bottom), its meta line, the gaps and 8 px of slack for the line estimates: what a cell spends besides the headline and the excerpt (pages.css .ed-item). */
const ITEM_CHROME = 2 * 14 + 14 + 2 * 4 + 8;
/** The excerpt's size in a Briefing item (pages.css .ed-dek). */
const ITEM_DEK_PX = 14;
/** The most excerpt lines an item shows. */
const ITEM_DEK_MAX = 6;
/** A cell at least this tall sets its headline at a side story's sizes, not a list line's. */
const ITEM_TALL = 120;
/** The number column and its gap. */
const ITEM_NUM_W = 24;

export function Briefing(props: TemplateProps) {
  const { page, cards, grid, readIds, onOpen } = props;
  if (grid.phone && grid.cols < 4 && page.slots.length > 0 && page.slots.every((s) => s.role === 'item')) return <PhoneList page={page} cards={cards} grid={grid} readIds={readIds} onOpen={onOpen} fromRow={page.band ? 2 : 1} />;
  return (
    <>
      {page.slots.map((slot) => {
        const card = slot.storyId !== null ? cards[slot.storyId] : undefined;
        if (!card) return null;
        const read = readIds.has(card.id);
        // A section's last few stories fill the page as picture tiles (lib/edition/templates, layoutBriefing).
        if (slot.role === 'side' || slot.role === 'tile') return <StoryPanel key={slot.storyId} slot={slot} card={card} grid={grid} read={read} onOpen={onOpen} layout="stack" />;
        const box = spanPx(grid, slot.colSpan, slot.rowSpan);
        const width = box.w - 24 - ITEM_NUM_W;
        // A tall cell (a big stage, few items) takes a bigger headline, fitted in about half of it; the excerpt fills the rest.
        const tall = box.h - ITEM_CHROME >= ITEM_TALL ? fitSlot({ widthPx: width, heightPx: (box.h - ITEM_CHROME) * 0.5, title: card.title, role: 'side' }) : null;
        const fit = tall?.ok ? { titlePx: tall.titlePx, titleLines: tall.titleLines, dekLines: 0 } : slot.fit;
        const room = box.h - ITEM_CHROME - fit.titleLines * fit.titlePx * TITLE_LINE_HEIGHT;
        const lines = card.excerpt.trim() && room > 0 ? Math.min(ITEM_DEK_MAX, Math.floor(room / (ITEM_DEK_PX * DEK_LINE_HEIGHT)), wrapLines(card.excerpt, width, ITEM_DEK_PX)) : 0;
        return (
          <article key={slot.storyId} className="ed-story ed-item" data-slot data-story-id={card.id} data-n={slot.n} data-role="item" data-layout="item" data-read={read ? 'true' : undefined} style={placement(slot)}>
            <b className="ed-item-n" aria-hidden="true">
              {slot.n ?? ''}
            </b>
            <div className="ed-body">
              <Headline text={card.title} fit={fit} onOpen={() => onOpen(card.id)} />
              <span className="ed-meta">{kickerText(card)}</span>
              <Dek text={card.excerpt} lines={lines} />
            </div>
            {read && <ReadMark />}
          </article>
        );
      })}
    </>
  );
}
