/**
 * @file BookCover.tsx
 * @description The one cover renderer: resolves the cover (the server's, or the blob saved on this device) and, when a book has none, draws a plain typographic cover instead: a soft hue picked from the title, the title in Literata, a short rule and the author; small covers (`fallbackTitle={false}`) keep only the first letter. The type scales with the cover's width (container units), so the same placeholder reads at 36 px and at 180 px. `useBookCoverUrl` returns the image address alone, for backdrops.
 * Used by: BookGrid, BookHero, BookSidePanel, CommonplaceView, EpubReaderChrome, edition templates (Cover, QuotePage), entries/ContinueRow.
 */
/* eslint-disable react-refresh/only-export-components -- the cover renderer exports its hue and URL helpers next to the component; hot reload falls back to a full reload */

import { useState, type CSSProperties } from 'react';
import { cn } from '@/lib/utils';
import { api } from '@/api/client';
import { useOfflineItem } from '@/stores/offline';
import { useCachedImageUrl } from '@/hooks/useCachedImageUrl';
import { HUE_NAMES, hueVar, type HueName } from '@frameer/lib/hues';
import type { Book } from '@/types/api';
import './books.css';

interface BookCoverProps {
  book: Book;
  className?: string;
  rounded?: 'lg' | 'xl' | 'none';
  showProgress?: boolean;
  progress?: number;
  priority?: boolean;
  fallbackTitle?: boolean;
}

/** Gray reads as "missing", so a placeholder takes one of the nine colours, the same one for a title every time. */
const PLACEHOLDER_HUES = HUE_NAMES.filter((h) => h !== 'gray');

export function placeholderHue(title: string): HueName {
  let hash = 0;
  for (let i = 0; i < title.length; i += 1) hash = (hash * 31 + title.charCodeAt(i)) >>> 0;
  return PLACEHOLDER_HUES[hash % PLACEHOLDER_HUES.length];
}

/** The cover a book without one gets: its title and author set on a soft hue. */
export function CoverPlaceholder({ book, withTitle = true }: { book: Pick<Book, 'title' | 'author'>; withTitle?: boolean }) {
  const hue = placeholderHue(book.title || '?');
  const style = { '--ph-bg': hueVar(hue, 'fill'), '--ph-ink': hueVar(hue, 'ink'), '--ph-rule': hueVar(hue, 'stroke') } as CSSProperties;
  const initial = (book.title || '?').replace(/^(the|an|a)\s+/i, '').trim().charAt(0).toUpperCase() || '?';
  return (
    <div className="bk-ph" style={style} data-hue={hue} aria-hidden="true">
      {withTitle ? (
        <>
          <span className="bk-ph-t">{book.title}</span>
          <i className="bk-ph-rule" />
          {book.author ? <span className="bk-ph-a">{book.author}</span> : null}
        </>
      ) : (
        <span className="bk-ph-i">{initial}</span>
      )}
    </div>
  );
}

export function BookCover({
  book,
  className,
  rounded = 'lg',
  showProgress = false,
  progress = 0,
  priority = false,
  fallbackTitle = true,
}: BookCoverProps) {
  const [imageError, setImageError] = useState(false);
  const offlineItem = useOfflineItem('book', String(book.id));
  const hasLibraryRecord = book.user_id !== "";

  const coverUrl = hasLibraryRecord
    ? api.getBookCoverUrl(book.id, book.updated_at)
    : (offlineItem?.coverUrl || book.cover_path || '');

  const coverBlobUrl = useCachedImageUrl({
    cacheKey: offlineItem?.coverCacheKey,
    imageUrl: coverUrl,
    authenticated: hasLibraryRecord,
  });

  const radiusClass =
    rounded === 'none' ? '' : rounded === 'xl' ? 'rounded-xl' : 'rounded-lg';

  return (
    <div
      className={cn(
        'relative w-full h-full overflow-hidden bg-[var(--color-surface-tertiary)]',
        radiusClass,
        className
      )}
    >
      {coverBlobUrl && !imageError ? (
        <img
          src={coverBlobUrl}
          alt={book.title}
          className="w-full h-full object-cover"
          onError={() => setImageError(true)}
          loading={priority ? 'eager' : 'lazy'}
          draggable={false}
        />
      ) : (
        <CoverPlaceholder book={book} withTitle={fallbackTitle} />
      )}

      {showProgress && progress > 0 && (
        <div className="absolute bottom-0 left-0 right-0 h-1 bg-black/20">
          <div
            className="h-full bg-[var(--color-accent-fg)] transition-all"
            style={{ width: `${Math.min(progress * 100, 100)}%` }}
          />
        </div>
      )}
    </div>
  );
}
