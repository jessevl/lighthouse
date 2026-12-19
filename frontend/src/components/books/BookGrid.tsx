/**
 * @file BookGrid.tsx
 * @description The cover grid of the library and the Recently added shelf. Each card is a cover that opens the reader, with the title (two lines at most), the author and where the reader is: a thin bar and the percentage while reading, "Finished" once done, nothing before it starts. Under the pointer the cover lifts and two round buttons appear in its corner: ⓘ opens the side panel (desktop only) and ⋯ opens the app's menu (Read, Details, Edit title and author, Save or Remove on this device, Mark finished, Delete). Right-click, the menu key and a long press open the same menu at the cover. Edit swaps the caption for a small inline form.
 * Columns follow the stage's width, not the window's: as many 148 px covers as fit; the `shelf` variant is one row of six (three on a phone).
 * Used by: BooksView (the library and Recently added).
 */

import { useState, useRef, useEffect } from 'react';
import { askName } from './bookAsk';
import { cn } from '@/lib/utils';
import { LineIcon } from '@/icons/LineIcon';
import { api } from '@/api/client';
import { useBooksStore } from '@/stores/books';
import type { Book as BookType } from '@/types/api';
import { saveBookOffline, removeOfflineItem } from '@/lib/offline/blob-cache';
import { useOfflineItem } from '@/stores/offline';
import { Menu, type MenuNode } from '@/components/ui/Menu';
import { useLongPress } from '@frameer/hooks';
import { BookCover } from './BookCover';
import { seriesCaption } from './libraryModel';
import './books.css';

interface BookGridProps {
  books: BookType[];
  progressCache: Record<string, { percentage: number }>;
  /** A click on the cover: the reader. */
  onOpenBook: (book: BookType) => void;
  /** The ⓘ corner button: the book's details panel. Left out where there is no side panel (phones, tablets). */
  onShowDetails?: (book: BookType, editing?: boolean) => void;
  onDeleteBook: (book: BookType) => void;
  /** One row of six covers (three on a phone), for the Recently added shelf. */
  shelf?: boolean;
  /** Selecting: a press on a cover marks it instead of opening it (the library's Select). */
  selecting?: boolean;
  selected?: ReadonlySet<string>;
  onToggleSelect?: (book: BookType) => void;
  /** Books per series in the library, for "Book 2 of 3" under the author. */
}

export function BookGrid({ books, progressCache, onOpenBook, onShowDetails, onDeleteBook, shelf, selecting, selected, onToggleSelect }: BookGridProps) {
  return (
    <div className={cn('bk-grid', shelf && 'bk-shelf')} data-testid={shelf ? 'books-shelf' : 'books-grid'}>
      {books.map((book) => (
        <BookCard
          key={book.id}
          book={book}
          progress={progressCache[book.id]?.percentage || 0}
          onOpen={() => (selecting && onToggleSelect ? onToggleSelect(book) : onOpenBook(book))}
          selecting={selecting}
          selected={selected?.has(book.id)}
          seriesCaption={seriesCaption(book)}
          onDetails={onShowDetails ? (editing?: boolean) => onShowDetails(book, editing) : undefined}
          onDelete={() => onDeleteBook(book)}
        />
      ))}
    </div>
  );
}

/** Where the reader is, under the author: a bar and the percentage, or Finished. */
export function BookState({ progress }: { progress: number }) {
  if (progress >= 1) {
    return (
      <span className="bk-state" data-state="finished">
        <LineIcon name="check" inherit size={12} aria-hidden="true" />
        Finished
      </span>
    );
  }
  if (progress <= 0) return null;
  const pct = Math.max(1, Math.round(progress * 100));
  return (
    <span className="bk-state" data-state="reading">
      <span className="bk-mini" aria-hidden="true">
        <i style={{ width: `${pct}%` }} />
      </span>
      {pct}%
    </span>
  );
}

function BookCard({
  book,
  progress,
  onOpen,
  onDetails,
  onDelete,
  selecting,
  selected,
  seriesCaption: seriesLine,
}: {
  book: BookType;
  progress: number;
  selecting?: boolean;
  selected?: boolean;
  seriesCaption?: string;
  onOpen: () => void;
  onDetails?: (editing?: boolean) => void;
  onDelete: () => void;
}) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [editTitle, setEditTitle] = useState(book.title);
  const [editAuthor, setEditAuthor] = useState(book.author || '');
  const [isSaving, setIsSaving] = useState(false);
  const titleInputRef = useRef<HTMLInputElement>(null);
  // Elements held in state (callback refs): the menu reads them while rendering.
  const [coverEl, setCoverEl] = useState<HTMLButtonElement | null>(null);
  const [moreEl, setMoreEl] = useState<HTMLButtonElement | null>(null);
  const updateBook = useBooksStore((s) => s.updateBook);
  const markFinished = useBooksStore((s) => s.markFinished);
  const collections = useBooksStore((s) => s.collections);
  const addToCollection = useBooksStore((s) => s.addToCollection);
  const removeFromCollection = useBooksStore((s) => s.removeFromCollection);
  const createCollection = useBooksStore((s) => s.createCollection);
  const hasLibraryRecord = book.user_id !== "";

  // Offline state
  const offlineItem = useOfflineItem('book', String(book.id));
  const isSavedOffline = offlineItem != null;
  const [isSavingOffline, setIsSavingOffline] = useState(false);
  const coverUrl = hasLibraryRecord ? api.getBookCoverUrl(book.id) : offlineItem?.coverUrl || book.cover_path || '';

  // Focus title input when entering edit mode
  useEffect(() => {
    if (isEditing) {
      setTimeout(() => titleInputRef.current?.focus(), 50);
    }
  }, [isEditing]);

  // Sync local state if book prop changes
  // (adjusted during render: an effect would paint the stale draft first)
  const [seenBook, setSeenBook] = useState({ title: book.title, author: book.author });
  if (seenBook.title !== book.title || seenBook.author !== book.author) {
    setSeenBook({ title: book.title, author: book.author });
    setEditTitle(book.title);
    setEditAuthor(book.author || '');
  }

  const handleStartEdit = () => {
    setEditTitle(book.title);
    setEditAuthor(book.author || '');
    setIsEditing(true);
  };

  const handleCancelEdit = () => {
    setIsEditing(false);
    setEditTitle(book.title);
    setEditAuthor(book.author || '');
  };

  const handleSaveEdit = async () => {
    const trimmedTitle = editTitle.trim();
    if (!trimmedTitle) return;

    // Skip if nothing changed
    if (trimmedTitle === book.title && editAuthor.trim() === (book.author || '')) {
      setIsEditing(false);
      return;
    }

    setIsSaving(true);
    try {
      await updateBook(book.id, {
        title: trimmedTitle,
        author: editAuthor.trim(),
      });
      setIsEditing(false);
    } catch (err) {
      console.error('[books] Failed to update book:', err);
    } finally {
      setIsSaving(false);
    }
  };

  const handleEditKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleSaveEdit();
    } else if (e.key === 'Escape') {
      handleCancelEdit();
    }
  };

  const handleToggleOffline = async () => {
    if (isSavedOffline) {
      await removeOfflineItem(`/offline/books/${book.id}`);
      return;
    }
    setIsSavingOffline(true);
    try {
      const bookUrl = api.getBookFileUrl(book.id);
      const authHeader = api.isAuthenticated() ? await api.getFreshAuthHeader() : '';
      await saveBookOffline(book.id, book.title, bookUrl, authHeader, coverUrl, book.author);
    } catch (err) {
      console.error('[books] Offline save failed:', err);
    } finally {
      setIsSavingOffline(false);
    }
  };

  const handleMarkFinished = async () => {
    try {
      await markFinished(book.id);
    } catch (err) {
      console.error('[books] Failed to mark book as finished:', err);
    }
  };

  /** The menu under the ⋯ button, or, where the corner is hidden (touch screens), over the cover's upper half. */
  const openMenuAtCover = () => {
    const more = moreEl?.getBoundingClientRect();
    if (more && more.width > 0) {
      setMenu({ x: more.left, y: more.bottom + 6 });
      return;
    }
    const cover = coverEl?.getBoundingClientRect();
    if (cover) setMenu({ x: cover.left + 12, y: cover.top + cover.height * 0.3 });
  };

  const { longPressHandlers } = useLongPress({
    enabled: !isEditing,
    onLongPress: (event) => {
      event.preventDefault();
      event.stopPropagation();
      // At the finger, so the menu opens where the press was.
      const touch = 'touches' in event ? event.touches[0] : undefined;
      if (touch) setMenu({ x: touch.clientX, y: touch.clientY });
      else openMenuAtCover();
    },
    duration: 450,
  });

  const nodes: MenuNode[] = [
    { type: 'header', label: book.title },
    { type: 'item', id: 'read', label: progress > 0 && progress < 1 ? 'Continue reading' : 'Read', icon: <LineIcon name="open" size={16} />, onSelect: onOpen },
    ...(onDetails ? [{ type: 'item' as const, id: 'details', label: 'Details', icon: <LineIcon name="info" size={16} />, onSelect: () => onDetails() }] : []),
    ...(hasLibraryRecord ? [{ type: 'item' as const, id: 'edit', label: 'Edit details', icon: <LineIcon name="rename" size={16} />, onSelect: () => (onDetails ? onDetails(true) : handleStartEdit()) }] : []),
    {
      type: 'item',
      id: 'offline',
      label: isSavedOffline ? 'Remove from this device' : isSavingOffline ? 'Saving…' : 'Save on this device',
      icon: <LineIcon name={isSavedOffline ? 'offlineoff' : 'download'} size={16} />,
      disabled: isSavingOffline,
      onSelect: () => void handleToggleOffline(),
    },
    ...(hasLibraryRecord
      ? [{
          type: 'item' as const,
          id: 'collections',
          label: 'Collections',
          icon: <LineIcon name="allboards" size={16} />,
          submenuLabel: `Collections for ${book.title}`,
          submenu: [
            ...collections.map((c): MenuNode => {
              const inIt = c.book_ids.includes(book.id);
              return { type: 'item', id: `col-${c.id}`, label: c.name, checked: inIt, onSelect: () => void (inIt ? removeFromCollection(c.id, book.id) : addToCollection(c.id, [book.id])).catch(() => {}) };
            }),
            ...(collections.length ? [{ type: 'sep' } satisfies MenuNode] : []),
            {
              type: 'item',
              id: 'col-new',
              label: 'New collection…',
              icon: <LineIcon name="plus" size={16} />,
              onSelect: () => {
                void askName('Name of the new collection').then((name) => (name ? createCollection(name).then((c) => addToCollection(c.id, [book.id])) : undefined)).catch(() => {});
              },
            },
          ] satisfies MenuNode[],
        }]
      : []),
    ...(hasLibraryRecord && progress < 1 ? [{ type: 'item' as const, id: 'finished', label: 'Mark finished', icon: <LineIcon name="check" size={16} />, onSelect: () => void handleMarkFinished() }] : []),
    ...(hasLibraryRecord ? ([{ type: 'sep' }, { type: 'item', id: 'delete', label: 'Delete…', icon: <LineIcon name="trash" size={16} />, danger: true, onSelect: onDelete }] satisfies MenuNode[]) : []),
  ];

  return (
    <div className="bk-card" data-menu-open={menu ? 'true' : undefined} data-selected={selected ? 'true' : undefined}>
      {/* Cover: opens the book; the corner buttons beside it open the details and the menu */}
      <div className="bk-gcover">
        <button
          ref={setCoverEl}
          type="button"
          onClick={isEditing ? undefined : onOpen}
          className="bk-cover bk-gcover-face bk-open"
          aria-label={selecting ? `${selected ? 'Deselect' : 'Select'} ${book.title}` : book.title}
          aria-pressed={selecting ? Boolean(selected) : undefined}
          title={book.title}
          onTouchStart={longPressHandlers.onTouchStart}
          onTouchMove={longPressHandlers.onTouchMove}
          onTouchEnd={longPressHandlers.onTouchEnd}
          onTouchCancel={longPressHandlers.onTouchCancel}
          onContextMenu={(e) => {
            e.preventDefault();
            // A long press on a touch screen fires contextmenu too; the long press has placed the menu already.
            if (isEditing || menu) return;
            setMenu({ x: e.clientX, y: e.clientY });
          }}
          onKeyDown={(e) => {
            // The keyboard's menu key, and Shift+F10, open the same menu.
            if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
              e.preventDefault();
              openMenuAtCover();
            }
          }}
        >
          <BookCover book={book} rounded="none" />
          {selecting ? (
            <span className="bk-check" data-on={selected ? 'true' : undefined} aria-hidden="true">
              {selected ? <LineIcon name="check" inherit size={14} /> : null}
            </span>
          ) : null}
          {isSavedOffline || isSavingOffline ? (
            <span className="bk-badge" title={isSavingOffline ? 'Saving on this device' : 'Saved on this device'}>
              <LineIcon name={isSavingOffline ? 'spinner' : 'download'} inherit size={11} className={isSavingOffline ? 'bk-spin' : undefined} aria-hidden="true" />
              {isSavingOffline ? 'Saving' : 'Saved'}
            </span>
          ) : null}
        </button>
        {!isEditing && !selecting ? (
          <div className="bk-corner">
            {onDetails ? (
              <button type="button" className="bk-act" aria-label={`Book details: ${book.title}`} title="Details" onClick={(e) => { e.stopPropagation(); onDetails(); }}>
                <LineIcon name="info" inherit size={15} aria-hidden="true" />
              </button>
            ) : null}
            <button
              ref={setMoreEl}
              type="button"
              className="bk-act"
              aria-label={`More for ${book.title}`}
              title="More"
              aria-haspopup="menu"
              aria-expanded={menu !== null}
              onClick={(e) => {
                e.stopPropagation();
                if (menu) setMenu(null);
                else openMenuAtCover();
              }}
            >
              <LineIcon name="more" inherit size={15} aria-hidden="true" />
            </button>
          </div>
        ) : null}
      </div>

      {/* Title and author — editable or display */}
      {isEditing ? (
        <div className="bk-edit">
          <input ref={titleInputRef} type="text" value={editTitle} onChange={(e) => setEditTitle(e.target.value)} onKeyDown={handleEditKeyDown} placeholder="Title" aria-label="Title" />
          <input type="text" value={editAuthor} onChange={(e) => setEditAuthor(e.target.value)} onKeyDown={handleEditKeyDown} placeholder="Author" aria-label="Author" />
          <div className="row">
            <button type="button" className="bk-cta sm" onClick={handleSaveEdit} disabled={isSaving || !editTitle.trim()}>
              Save
            </button>
            <button type="button" className="lh-tool sm" onClick={handleCancelEdit}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="bk-cap">
          <h3 title={book.title}>{book.title}</h3>
          <span className="by">{book.author || 'Unknown author'}</span>
          {seriesLine ? <span className="by bk-series" data-testid="series-caption">{seriesLine}</span> : null}
          <BookState progress={progress} />
        </div>
      )}

      {menu ? <Menu nodes={nodes} ariaLabel={`${book.title} options`} x={menu.x} y={menu.y} onClose={() => setMenu(null)} restoreFocus={coverEl} toggleAnchor={moreEl} /> : null}
    </div>
  );
}
