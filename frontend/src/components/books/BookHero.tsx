/**
 * @file BookHero.tsx
 * @description Continue reading: the book you are reading as text on the paper, beside the reading desk's picture: a Continue reading kicker, the title in Literata, the author, chapter and time left, the progress and how much is read, the Continue and Contents buttons, and under them the other open books as "Also open" rows. Continue opens the reader at once, as a press on the open book in the picture does; the rows open the reader and a corner ⓘ opens the book's side panel.
 * Used by: BooksView.
 */
/* eslint-disable react-refresh/only-export-components -- the hero exports its subline rule beside the component, both read by the same views; hot reload falls back to a full reload */
import { LineIcon } from '@/icons/LineIcon';
import { formatDuration } from '@/lib/format-duration';
import { useBooksStore } from '@/stores/books';
import { BookCover } from './BookCover';
import { minutesLeftInBook } from './libraryModel';
import type { Book, BookProgress } from '@/types/api';
import './books.css';

interface BookHeroProps {
  book: Book;
  progress: BookProgress | undefined;
  onContinue: (book: Book) => void;
  onContents: (book: Book) => void;
  secondaryInProgress: Book[];
  secondaryProgressMap: Record<string, BookProgress>;
  onOpenSecondary: (book: Book) => void;
  /** Opens the book's side panel (desktop only): the ⓘ corner on each secondary cover, as in the grid. */
  onDetails?: (book: Book) => void;
}

/** The line under the title: author, chapter and the time left, whichever are known. */
export function heroSubline(book: Book, progress: BookProgress | undefined, minutesLeft: number | null): string {
  const parts: string[] = [];
  if (book.author) parts.push(book.author);
  if (progress?.chapter) parts.push(progress.chapter);
  if (minutesLeft != null) parts.push(`${formatDuration(minutesLeft)} left in the book`);
  return parts.join(' · ');
}

export function BookHero({ book, progress, onContinue, onContents, secondaryInProgress, secondaryProgressMap, onOpenSecondary, onDetails }: BookHeroProps) {
  const percentage = Math.min(Math.max(progress?.percentage ?? 0, 0), 1);
  const pct = Math.round(percentage * 100);
  const totalMinutes = useBooksStore((s) => s.bookMinutes[book.id]);
  const left = minutesLeftInBook(totalMinutes, percentage);
  const also = secondaryInProgress.slice(0, 3);

  return (
    <section className="bk-hero" aria-label="Continue reading" data-testid="continue-card" data-alone={also.length === 0}>
      <div className="txt">
        <span className="bk-kick kick">Continue reading</span>
        <h2>{book.title}</h2>
        <div className="sub">{heroSubline(book, progress, left)}</div>
        <div className="bk-prog">
          <div className="bk-bar2" role="progressbar" aria-label="Progress" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
            <span style={{ width: `${pct}%` }} />
          </div>
          <span className="bk-pct">{pct}% read</span>
        </div>
        <div className="bk-actions">
          <button type="button" className="bk-cta" onClick={() => onContinue(book)}>
            Continue
          </button>
          <button type="button" className="lh-tool" onClick={() => onContents(book)}>
            Contents
          </button>
        </div>
      </div>

      {also.length > 0 ? (
        <div className="bk-also">
          <span className="bk-kick">Also open</span>
          {also.map((b) => (
            <div key={b.id} className="bk-gcover bk-thumbwrap">
              <button type="button" className="bk-thumb" onClick={() => onOpenSecondary(b)} title={b.title}>
                <div className="bk-cover sm bk-gcover-face">
                  <BookCover book={b} rounded="none" fallbackTitle={false} />
                </div>
                <div className="t">
                  <b>{b.title}</b>
                  <span>{Math.round((secondaryProgressMap[b.id]?.percentage ?? 0) * 100)}%</span>
                </div>
              </button>
              {onDetails ? (
                <button type="button" className="bk-info sm" aria-label={`Details for ${b.title}`} title="Book details" onClick={() => onDetails(b)}>
                  <LineIcon name="info" size={12} inherit />
                </button>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}
