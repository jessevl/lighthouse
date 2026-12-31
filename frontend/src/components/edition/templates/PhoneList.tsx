/**
 * @file PhoneList.tsx
 * @description The phone's list: one paper card of numbered lines, in the stories' order (their cells only number them), each a headline, a meta line (an aggregator's story names the site it links to with its points and comments, lib/edition/links) and, where the page has room, its excerpt. The lines fill the page: excerpt lines first, then one larger headline size for the whole list (lib/edition/list, listStyle), and each line's text sits in the middle of its share of the height.
 * A Briefing's list fills its page (under a small section's band); an Opener's sits under the section band, reaching up into the room the band leaves in its row.
 * Used by: templates/Briefing, templates/Opener.
 */
import { useContext } from 'react';
import { listMeta } from '@/lib/edition/links';
import { LIST_DEK_PX, LIST_FOOT, listHeight, listStyle, listTextWidth, listTitleLines } from '@/lib/edition/list';
import { Dek, Headline, NextRoom, ReadMark, type TemplateProps } from './parts';

interface PhoneListProps extends Pick<TemplateProps, 'page' | 'cards' | 'grid' | 'readIds' | 'onOpen'> {
  /** The grid row the list starts in, from 1. */
  fromRow: number;
  /** How far it reaches up into the row above (the room a band leaves in its row). */
  lift?: number;
}

export function PhoneList({ page, cards, grid, readIds, onOpen, fromRow, lift = 0 }: PhoneListProps) {
  const items = page.slots
    .filter((s) => s.storyId !== null && s.role === 'item' && cards[s.storyId])
    .sort((a, b) => (a.n ?? 99) - (b.n ?? 99) || a.row - b.row || a.col - b.col)
    .map((slot) => {
      const card = cards[slot.storyId as string];
      return { slot, card, meta: listMeta(card) };
    });
  const foot = useContext(NextRoom);
  // The height the binder sized the list for (under a band when it starts below the first row), the pill's strip kept free whether or not the pill shows.
  const height = listHeight(grid, fromRow > 1) + LIST_FOOT - Math.max(foot, LIST_FOOT);
  const style = listStyle(grid, items.map((it) => ({ title: it.card.title, excerpt: it.meta.excerpt })), height);
  const width = listTextWidth(grid);
  return (
    <div className="ed-list" style={{ gridColumn: '1 / -1', gridRow: `${fromRow} / -1`, marginTop: lift ? -lift : undefined, marginBottom: foot }}>
      {items.map(({ slot, card, meta }) => {
        const read = readIds.has(card.id);
        const fit = { titlePx: style.titlePx, titleLines: listTitleLines(card.title, width, style.titlePx), dekLines: 0 };
        return (
          <article key={slot.storyId} className="ed-story ed-item" data-slot data-story-id={card.id} data-n={slot.n} data-role="item" data-layout="item" data-read={read ? 'true' : undefined}>
            <div className="ed-item-in">
              <b className="ed-item-n" aria-hidden="true">
                {slot.n ?? ''}
              </b>
              <div className="ed-body">
                <Headline text={card.title} fit={fit} onOpen={() => onOpen(card.id)} />
                <span className="ed-meta">{meta.line}</span>
                <Dek text={meta.excerpt} lines={style.dekLines} px={LIST_DEK_PX} />
              </div>
            </div>
            {read && <ReadMark />}
          </article>
        );
      })}
    </div>
  );
}
