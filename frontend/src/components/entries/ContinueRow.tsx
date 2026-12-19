/**
 * @file ContinueRow.tsx
 * @description Continue: at the top of All feeds (StoryList), up to three things started and not finished, across stories (a ring and the minutes left), and books (a cover and the percentage). Headlines in Literata. A story the list does not hold is fetched with getEntry, and its row stays hidden if that fails (offline). Not an `article.lh-row`: it is a different kind of row.
 * Story progress is saved by the reader (lib/story-progress); books come from their own store.
 * Used by: StoryList (Today, list layout).
 */
import { useEffect, useMemo, useState } from 'react';
import { api } from '@/api/client';
import { STORY_PROGRESS_CHANGED, continueStories, type ContinueStory } from '@/lib/story-progress';
import { useHandoffSync } from '@/lib/handoff';
import { useBooksStore } from '@/stores/books';
import { useEntriesStore } from '@/stores/entries';
import { BookCover } from '@/components/books/BookCover';
import { isArticleFeed } from '@/lib/feed-kind';
import type { Book, Entry } from '@/types/api';
import { CONTINUE_LIMIT, elsewhereNote, minutesLeft, pickContinue, type ContinueCandidate } from './continue-model';
import './entries.css';

type Resolved = Record<string, Entry | 'failed'>;

type Row =
  | (ContinueCandidate & { kind: 'story'; record: ContinueStory; entry: Entry })
  | (ContinueCandidate & { kind: 'book'; book: Book; percentage: number; chapter: string });

const toMs = (iso: string | null | undefined) => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? t : 0;
};

function useStarted(): ContinueStory[] {
  useHandoffSync(); // the pull that brings stories started on other devices
  const [list, setList] = useState(() => continueStories(CONTINUE_LIMIT + 3));
  useEffect(() => {
    const update = () => setList(continueStories(CONTINUE_LIMIT + 3));
    window.addEventListener(STORY_PROGRESS_CHANGED, update);
    window.addEventListener('storage', update);
    return () => {
      window.removeEventListener(STORY_PROGRESS_CHANGED, update);
      window.removeEventListener('storage', update);
    };
  }, []);
  return list;
}

/** Fetch entries by id once each; a failure (offline) is remembered so the row stays hidden. */
function useFetched(ids: string[], skip: (id: string) => boolean): Resolved {
  const [resolved, setResolved] = useState<Resolved>({});
  const key = ids.join(',');
  useEffect(() => {
    let live = true;
    for (const id of ids) {
      if (skip(id) || resolved[id]) continue;
      api
        .getEntry(id)
        .then((entry) => live && setResolved((r) => ({ ...r, [id]: entry })))
        .catch(() => live && setResolved((r) => ({ ...r, [id]: 'failed' })));
    }
    return () => {
      live = false;
    };
    // `resolved` and `skip` are read for what is already known; the ids are the trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return resolved;
}

function useContinueRows(entries: Entry[]): Row[] {
  const started = useStarted();
  const listed = useMemo(() => new Map(entries.map((e) => [e.id, e] as const)), [entries]);
  const storyEntries = useFetched(
    started.map((r) => r.id),
    (id) => listed.has(id),
  );

  const books = useBooksStore((s) => s.books);
  const progressCache = useBooksStore((s) => s.progressCache);
  const recentBookActivity = useBooksStore((s) => s.recentBookActivity);
  const fetchBooks = useBooksStore((s) => s.fetchBooks);
  useEffect(() => {
    if (useBooksStore.getState().books.length === 0) void fetchBooks().catch(() => {});
  }, [fetchBooks]);

  return useMemo(() => {
    const rows: Row[] = [];
    for (const record of started) {
      const found = listed.get(record.id) ?? storyEntries[record.id];
      if (!found || found === 'failed') continue;
      // Stories only: an episode or a video with a saved position belongs to Listen or Watch.
      if (found.media_state != null || (found.feed && !isArticleFeed(found.feed))) continue;
      rows.push({ kind: 'story', id: `story:${record.id}`, at: record.updatedAt, record, entry: found });
    }
    for (const book of books) {
      const p = progressCache[book.id];
      const pct = p?.percentage ?? 0;
      if (!(pct > 0 && pct < 1)) continue;
      rows.push({ kind: 'book', id: `book:${book.id}`, at: Math.max(toMs(recentBookActivity[book.id]), toMs(p?.updated_at)), book, percentage: pct, chapter: p?.chapter ?? '' });
    }
    return pickContinue(rows);
  }, [started, listed, storyEntries, books, progressCache, recentBookActivity]);
}

/** Leave Today for the Books view, whose stage draws the reader. */
function goTo(mediaType: 'books') {
  useEntriesStore.getState().setFilter({ status: 'all', feedId: null, categoryId: null, starred: false, searchQuery: '', mediaType });
}

export function ContinueRow({ entries, onSelect }: { entries: Entry[]; onSelect: (entry: Entry) => void }) {
  const rows = useContinueRows(entries);
  if (rows.length === 0) return null;

  const open = (row: Row) => {
    if (row.kind === 'story') onSelect(row.entry);
    else if (row.kind === 'book') {
      goTo('books');
      useBooksStore.getState().openReader(row.book);
    }
  };

  return (
    <section className="lh-cont" aria-label="Continue" data-testid="continue-row">
      <h3 className="lh-cont-kick">Continue · {rows.length}</h3>
      <div className="lh-cont-list">
        {rows.map((row) => {
          let label: string;
          let trailing: string;
          let lead: React.ReactNode;
          if (row.kind === 'story') {
            label = row.entry.title;
            trailing = minutesLeft(row.record.readingTime ?? row.entry.reading_time, row.record.fraction) ?? `${Math.round(row.record.fraction * 100)}%`;
            if (row.record.elsewhere) trailing += ` · ${elsewhereNote(row.record.elsewhere)}`;
            lead = <span className="lh-cont-ring" aria-hidden="true" style={{ ['--p' as string]: `${Math.round(row.record.fraction * 100)}%` }} />;
          } else {
            label = row.chapter ? `${row.book.title}, ${row.chapter}` : row.book.title;
            trailing = `${Math.round(row.percentage * 100)}%`;
            lead = (
              <span className="lh-cont-cover" aria-hidden="true">
                <BookCover book={row.book} rounded="none" fallbackTitle={false} />
              </span>
            );
          }
          return (
            <button key={row.id} type="button" className="lh-cont-row" data-kind={row.kind} onClick={() => open(row)}>
              {lead}
              <span className="lh-cont-title">{label}</span>
              <span className="lh-cont-meta">{trailing}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
