/**
 * @file QuotePage.tsx
 * @description Quote: a real blockquote from a story, set large in Literata italic on the ink, with its source and a link to the story. The quote is never written for the reader; the binder only offers it for a blockquote of 40 to 240 characters, once per edition.
 * When the edition has none, or by the seed, the page sets the reader's own highlight instead: the same large italic, then "From <Book>, 62% read" with a small cover and a Continue button that opens the book. The open book stands beside the quote (or above it on a narrow page) with the highlighted line in the highlight's own colour and a coral ribbon at the reader's place; a page too small for it goes without.
 * Used by: components/edition/PageView.
 */
/* eslint-disable react-refresh/only-export-components -- bookPlace is a pure layout rule the page's tests import from here (hot reload falls back to a full reload) */
import { useState } from 'react';
import { BookCover } from '@/components/books/BookCover';
import { BookPicture } from '@/components/pictures/LazyPictures';
import { spanPx } from '@/lib/edition/grid';
import { percentText } from '@/lib/edition/shelf';
import { highlightHue } from '@/lib/pictures/quoteBook';
import { useBooksStore } from '@/stores/books';
import { useEditionStore } from '@/stores/edition';
import { openBookFromToday } from '../useShelf';
import { PAD, kickerText, placement, ReadMark, refit, Headline, type TemplateProps } from './parts';

const SOURCE_H = 64;
/** The open book as drawn is 300 x 200; on a page wide enough it stands up to 420 x 280 (the same proportions). */
const BOOK = { w: 420, h: 280 };
const BOOK_GAP = 24;
/** The book goes beside the quote from this inner width on, above it from this inner height on. */
const BESIDE_W = 640;
const ABOVE_H = 520;

/** Where the open book goes on a page of this inner size, and its size; null when the page is too small. */
export function bookPlace(innerW: number, innerH: number): { side: 'beside' | 'above'; w: number; h: number } | null {
  if (innerW >= BESIDE_W) {
    const w = Math.min(BOOK.w, Math.round(innerW * 0.34));
    return { side: 'beside', w, h: Math.round((w * BOOK.h) / BOOK.w) };
  }
  if (innerH >= ABOVE_H) {
    const h = Math.min(BOOK.h, Math.round(innerH * 0.26));
    return { side: 'above', w: Math.min(innerW, Math.round((h * BOOK.w) / BOOK.h)), h };
  }
  return null;
}

function ShelfQuotePage({ page, grid }: Pick<TemplateProps, 'page' | 'grid'>) {
  const slot = page.slots[0];
  const quote = useEditionStore((s) => s.binding?.shelfQuote);
  const book = useBooksStore((s) => s.books.find((b) => b.id === quote?.bookId));
  const highlights = useBooksStore((s) => (quote ? s.highlightsByBook[quote.bookId] : undefined));
  if (!slot || !quote) return null;
  const box = spanPx(grid, slot.colSpan, slot.rowSpan);
  const pad = PAD.quote;
  const place = bookPlace(box.w - 2 * pad, box.h - 2 * pad - SOURCE_H);
  const beside = place?.side === 'beside' ? place.w + BOOK_GAP : 0;
  const above = place?.side === 'above' ? place.h + BOOK_GAP : 0;
  const fit = refit('quote', box.w - 2 * pad - beside, box.h - 2 * pad - SOURCE_H - above, quote.text);
  const picture = place ? (
    <span className="ed-quote-book" data-testid="edition-shelf-book" aria-hidden="true" style={{ width: place.w, height: place.h }}>
      <BookPicture hue={highlightHue(highlights, quote.highlightId)} />
    </span>
  ) : null;
  const text = (
    <blockquote className="ed-quote" style={{ fontSize: fit.titlePx }}>
      &ldquo;{quote.text}&rdquo;
    </blockquote>
  );
  return (
    <article className="ed-story ed-quotepage" data-slot data-role="quote" data-layout="quote" data-shelf="true" data-book={place?.side} data-testid="edition-shelf-quote" style={placement(slot)}>
      {place?.side === 'above' && picture}
      {place?.side === 'beside' ? (
        <div className="ed-quote-row">
          {text}
          {picture}
        </div>
      ) : (
        text
      )}
      <div className="ed-quote-src">
        {book && (
          <span className="ed-quote-cover" aria-hidden="true">
            <BookCover book={book} rounded="none" fallbackTitle={false} />
          </span>
        )}
        <span className="ed-quote-meta">
          <span className="ed-quote-from">
            From <i>{quote.bookTitle}</i>, {percentText(quote.percentage)} read
          </span>
        </span>
        {book && (
          <button type="button" className="ed-quote-go" data-testid="edition-shelf-continue" onClick={() => openBookFromToday(book)}>
            Continue
          </button>
        )}
      </div>
    </article>
  );
}

export function QuotePage({ page, cards, grid, readIds, onOpen }: TemplateProps) {
  const slot = page.slots[0];
  const card = slot && slot.storyId !== null ? cards[slot.storyId] : undefined;
  const [broken, setBroken] = useState(false);
  if (slot?.shelf) return <ShelfQuotePage page={page} grid={grid} />;
  if (!slot || !card) return null;
  const text = card.quote ?? card.title;
  const box = spanPx(grid, slot.colSpan, slot.rowSpan);
  const pad = PAD.quote;
  const fit = refit('quote', box.w - 2 * pad, box.h - 2 * pad - SOURCE_H, text);
  const read = readIds.has(card.id);
  return (
    <article className="ed-story ed-quotepage" data-slot data-story-id={card.id} data-n={slot.n} data-role="quote" data-layout="quote" data-read={read ? 'true' : undefined} style={placement(slot)}>
      <blockquote className="ed-quote" style={{ fontSize: fit.titlePx }}>
        &ldquo;{text}&rdquo;
      </blockquote>
      <div className="ed-quote-src">
        {card.picture && !broken && <img className="ed-quote-thumb" src={card.picture} alt="" decoding="async" draggable={false} onError={() => setBroken(true)} />}
        <span className="ed-quote-meta">
          <Headline text={card.title} fit={{ titlePx: 15, titleLines: 2, dekLines: 0 }} onOpen={() => onOpen(card.id)} className="ed-quote-title" />
          <span className="ed-src">{kickerText(card)}</span>
        </span>
      </div>
      {read && <ReadMark />}
    </article>
  );
}
