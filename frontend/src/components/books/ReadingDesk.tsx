/**
 * @file ReadingDesk.tsx
 * @description The reading desk of Reading now: the picture of what you are reading, the year's case and the pile to read, with the harbour in its window. It is decoration: the Continue button beside it does what a press on the open book does, so nothing is lost without a pointer. The desk is fed by a pure model (lib/pictures/bookDesk) and loads as a lazy chunk.
 *
 * Used by: BooksView.
 */
import { useMemo } from 'react';
import { BookDeskPicture } from '@/components/pictures/LazyPictures';
import { useSyncMark } from '@/hooks/useSyncMark';
import { bookDeskModel } from '@/lib/pictures/bookDesk';
import { useReadingWeek } from '@/lib/reading-week';
import type { Book, BookProgress } from '@/types/api';
import { placeholderHue } from './BookCover';

interface ReadingDeskProps {
  books: Book[];
  progressCache: Record<string, BookProgress>;
  hero: Book | null;
  goal: number;
  /** Reads on: the same as the Continue button. */
  onRead: () => void;
}

export function ReadingDesk({ books, progressCache, hero, goal, onRead }: ReadingDeskProps) {
  const week = useReadingWeek();
  const fetching = useSyncMark().state === 'fetch';
  const todayMs = week.bars.find((b) => b.isToday)?.ms ?? 0;
  const model = useMemo(() => bookDeskModel({ books, progressCache, hero, goal, todayMs, hueOf: placeholderHue }), [books, progressCache, hero, goal, todayMs]);
  return (
    <div className="bk-desk" data-testid="reading-desk" aria-hidden="true">
      <BookDeskPicture model={model} fetching={fetching} onRead={onRead} />
    </div>
  );
}
