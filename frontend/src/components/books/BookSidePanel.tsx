/**
 * @file BookSidePanel.tsx
 * @description What opens in the stage's side panel when a book is picked in the library: the cover, title and author, progress, a Read button and Save or Remove offline, the details (added, size, language, publisher) and the book's highlights with their colours. `openBookPanel` fills the slot; the panel reads the stores itself, so it stays current while the book is read or highlighted.
 * Used by: BooksView, CommonplaceView.
 */
/* eslint-disable react-refresh/only-export-components -- the side panel exports the opener that builds it; hot reload falls back to a full reload */
import { displayChapter } from '@/lib/chapter-label';
import { useMemo, useState } from 'react';
import { askConfirm } from './bookAsk';
import { Fact, Facts } from '@frameer/components/ui';
import { LineIcon } from '@/icons/LineIcon';
import { api } from '@/api/client';
import { highlightHue, markColor } from '@/lib/book-highlights';
import { removeOfflineItem, saveBookOffline } from '@/lib/offline/blob-cache';
import { useBooksStore } from '@/stores/books';
import { useOfflineItem } from '@/stores/offline';
import { closeSidePanel, openSidePanel } from '@/stores/shell';
import { JarPicture } from '@/components/pictures/LazyPictures';
import { jarSlips } from '@/lib/pictures/jar';
import { BookCover } from './BookCover';
import { BookDetailsForm } from './BookDetailsForm';
import { seriesCaption } from './libraryModel';
import type { Book, BookHighlight } from '@/types/api';
import './books.css';
import './jar.css';

function formatSize(bytes: number): string | null {
  if (!bytes || bytes <= 0) return null;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(iso: string): string | null {
  const t = new Date(iso);
  return Number.isNaN(t.getTime()) ? null : t.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** One highlight as a card: the text on its marker colour, the day, and Remove. Shared with the Highlights view. */
export function HighlightCard({ highlight, onRemove, onOpen }: { highlight: BookHighlight; onRemove?: () => void; onOpen?: () => void }) {
  const hue = highlightHue(highlight.color);
  const date = formatDate(highlight.created_at);
  return (
    <div className="bk-hlcard" data-testid="book-highlight" data-hue={hue}>
      <blockquote style={{ ['--hl' as string]: markColor(highlight.color) }}>
        <mark>{highlight.text}</mark>
      </blockquote>
      {highlight.note ? <div className="note" data-testid="highlight-note">{highlight.note}</div> : null}
      <div className="meta">
        {highlight.chapter ? <span className="chn">{displayChapter(highlight.chapter)} ·</span> : null}
        <span className="bk-swatch" style={{ ['--hl-stroke' as string]: `var(--hue-${hue}-stroke)` }} aria-hidden="true" />
        <span>{hue}</span>
        {date ? <span>· {date}</span> : null}
        <span className="sp" />
        {onOpen ? (
          <button type="button" className="bk-hlrm" onClick={onOpen}>
            Open
          </button>
        ) : null}
        {onRemove ? (
          <button type="button" className="bk-hlrm" onClick={onRemove} aria-label="Remove highlight">
            Remove
          </button>
        ) : null}
      </div>
    </div>
  );
}

export function BookSidePanel({ book: snapshot, startEditing = false, onClose = closeSidePanel }: { book: Book; startEditing?: boolean; onClose?: () => void }) {
  const book = useBooksStore((s) => s.books.find((b) => b.id === snapshot.id)) ?? snapshot;
  const progress = useBooksStore((s) => s.progressCache[book.id]);
  const highlights = useBooksStore((s) => s.highlightsByBook[book.id]);
  const openReader = useBooksStore((s) => s.openReader);
  const deleteHighlight = useBooksStore((s) => s.deleteHighlight);
  const markFinished = useBooksStore((s) => s.markFinished);
  const deleteBook = useBooksStore((s) => s.deleteBook);
  const offlineItem = useOfflineItem('book', String(book.id));
  const [saving, setSaving] = useState(false);
  const hasLibraryRecord = book.user_id !== "";
  const [editing, setEditing] = useState(startEditing);

  const slips = useMemo(() => jarSlips(highlights), [highlights]);
  const pct = Math.round(Math.min(Math.max(progress?.percentage ?? 0, 0), 1) * 100);
  const details = useMemo(() => {
    const rows: Array<[string, string]> = [];
    const added = formatDate(book.created_at);
    if (added) rows.push(['Added', added]);
    const size = formatSize(book.file_size);
    if (size) rows.push(['Size', size]);
    if (book.language) rows.push(['Language', book.language]);
    if (book.publisher) rows.push(['Publisher', book.publisher]);
    return rows;
  }, [book.created_at, book.file_size, book.language, book.publisher]);

  const finish = async () => {
    try {
      await markFinished(book.id);
    } catch (err) {
      console.error('[books] Failed to mark book as finished:', err);
    }
  };

  const remove = async () => {
    if (!(await askConfirm(`Delete "${book.title}"?`, 'Delete'))) return;
    try {
      await deleteBook(book.id);
      closeSidePanel();
    } catch (err) {
      console.error('[books] Delete failed:', err);
    }
  };

  const toggleOffline = async () => {
    if (offlineItem) {
      await removeOfflineItem(`/offline/books/${book.id}`);
      return;
    }
    setSaving(true);
    try {
      const authHeader = api.isAuthenticated() ? await api.getFreshAuthHeader() : '';
      await saveBookOffline(book.id, book.title, api.getBookFileUrl(book.id), authHeader, api.getBookCoverUrl(book.id), book.author);
    } catch (err) {
      console.error('[books] Offline save failed:', err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bk-panel" data-testid="book-panel" style={{ position: 'relative' }}>
      <button type="button" className="bk-panel-close" aria-label="Close" onClick={onClose}>
        <LineIcon name="close" inherit size={16} />
      </button>
      {editing ? (
        <BookDetailsForm book={book} onDone={() => setEditing(false)} />
      ) : (
        <div className="top">
          <div className="bk-cover">
            <BookCover book={book} rounded="none" priority />
          </div>
          <div style={{ minWidth: 0, paddingRight: 24 }}>
            <h2>{book.title}</h2>
            {book.author ? <div className="by">{book.author}</div> : null}
            {book.series ? <div className="by" data-testid="series-line">{book.series}{seriesCaption(book) ? ` · ${seriesCaption(book)}` : ''}</div> : null}
          </div>
        </div>
      )}

      <div className="bk-prog">
        <div className="bk-bar2" role="progressbar" aria-label="Progress" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
          <span style={{ width: `${pct}%` }} />
        </div>
        <span className="bk-pct">{pct === 0 ? 'Not started' : pct >= 100 ? 'Finished' : `${pct}%`}</span>
      </div>
      {progress?.chapter && pct > 0 && pct < 100 ? <div className="by" style={{ marginTop: -8, fontSize: 12.5, color: 'var(--ink-2)' }}>{displayChapter(progress.chapter)}</div> : null}

      <div className="acts">
        <button type="button" className="bk-cta" onClick={() => openReader(book)}>
          Read
        </button>
        {hasLibraryRecord || offlineItem ? (
          <button type="button" className="lh-tool" onClick={() => void toggleOffline()} disabled={saving}>
            {saving ? 'Saving…' : offlineItem ? 'Remove offline' : 'Save offline'}
          </button>
        ) : null}
      </div>

      {hasLibraryRecord ? (
        <div className="acts">
          <button type="button" className="lh-tool" onClick={() => setEditing(true)} disabled={editing}>
            <LineIcon name="rename" inherit size={14} aria-hidden="true" />
            Edit details
          </button>
          {pct < 100 ? (
            <button type="button" className="lh-tool" onClick={() => void finish()}>
              <LineIcon name="check" inherit size={14} aria-hidden="true" />
              Mark finished
            </button>
          ) : null}
          <button type="button" className="lh-tool bk-danger" onClick={() => void remove()}>
            <LineIcon name="trash" inherit size={14} aria-hidden="true" />
            Delete
          </button>
        </div>
      ) : null}

      {details.length > 0 ? (
        <Facts className="bk-facts">
          {details.map(([label, value]) => (
            <Fact key={label} label={label}>{value}</Fact>
          ))}
        </Facts>
      ) : null}

      <div className="bk-hlbook" aria-label="Highlights">
        <div className="bk-jarhead">
          <div className="bk-sechead">
            <span className="bk-kick">Highlights</span>
            {highlights && highlights.length > 0 ? <span className="bk-note">{highlights.length}</span> : null}
          </div>
          {slips.length > 0 ? (
            <span className="bk-jar" data-testid="highlight-jar" data-slips={slips.length}>
              <JarPicture slips={slips} />
            </span>
          ) : null}
        </div>
        {!highlights || highlights.length === 0 ? (
          <p className="bk-note" style={{ whiteSpace: 'normal', margin: 0 }}>
            Nothing highlighted yet. Select text while you read to keep a passage.
          </p>
        ) : (
          highlights.map((h) => <HighlightCard key={h.id} highlight={h} onRemove={() => void deleteHighlight(book.id, h.id).catch(() => {})} />)
        )}
      </div>
    </div>
  );
}

/** Opens the book's side panel and loads its highlights. */
export function openBookPanel(book: Book, editing = false): void {
  void useBooksStore.getState().fetchHighlights(book.id);
  openSidePanel({ title: book.title, content: <BookSidePanel book={book} startEditing={editing} /> });
}
