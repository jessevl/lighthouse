/**
 * @file BookDetailsForm.tsx
 * @description Fixes a book's metadata where the details are: title, author, series, number in the series, language and cover (a picture from the device). It saves as you type, a moment after the last key (like Edit feed): no Save button, a quiet line says Saving, Saved, or what went wrong. An empty title is not saved. The cover goes up the moment a picture is chosen and the new one shows at once.
 * Used by: BookSidePanel (desktop side panel and the phone's details sheet).
 */
import { useEffect, useRef, useState } from 'react';
import { api } from '@/api/client';
import { useBooksStore } from '@/stores/books';
import type { Book, BookEdit } from '@/types/api';
import { LineIcon } from '@/icons/LineIcon';
import { BookCover } from './BookCover';
import { editPatch, type BookDraft } from './bookDetails';

const SAVE_DELAY_MS = 600;

const draftOf = (book: Book): BookDraft => ({
  title: book.title,
  author: book.author || '',
  series: book.series || '',
  seriesIndex: book.series_index && book.series_index > 0 ? String(book.series_index) : '',
  language: book.language || '',
});

export function BookDetailsForm({ book, onDone }: { book: Book; onDone: () => void }) {
  const updateBook = useBooksStore((s) => s.updateBook);
  const [draft, setDraft] = useState<BookDraft>(() => draftOf(book));
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [message, setMessage] = useState('');
  const timer = useRef<number | null>(null);
  const bookRef = useRef(book);
  useEffect(() => {
    bookRef.current = book;
  });
  const fileRef = useRef<HTMLInputElement>(null);

  const save = async (next: BookDraft) => {
    const patch: BookEdit | null = editPatch(bookRef.current, next);
    if (!patch) {
      setStatus('idle');
      return;
    }
    setStatus('saving');
    try {
      await updateBook(bookRef.current.id, patch);
      setStatus('saved');
    } catch (err) {
      setStatus('error');
      setMessage(String((err as Error).message).includes('400') ? 'That value is not accepted' : 'Could not save');
    }
  };

  const change = (field: keyof BookDraft, value: string) => {
    const next = { ...draft, [field]: value };
    setDraft(next);
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void save(next), SAVE_DELAY_MS);
  };

  // A pending save goes out when the form closes.
  const draftRef = useRef(draft);
  useEffect(() => {
    draftRef.current = draft;
  });
  useEffect(
    () => () => {
      if (timer.current) {
        window.clearTimeout(timer.current);
        const patch = editPatch(bookRef.current, draftRef.current);
        if (patch) void useBooksStore.getState().updateBook(bookRef.current.id, patch).catch(() => {});
      }
    },
    [],
  );

  const pickCover = async (file: File | undefined) => {
    if (!file) return;
    setStatus('saving');
    try {
      const updated = await api.uploadBookCover(book.id, file);
      useBooksStore.setState((state) => ({
        books: state.books.map((b) => (b.id === book.id ? { ...updated, reading_progress: b.reading_progress } : b)),
      }));
      setStatus('saved');
    } catch (err) {
      setStatus('error');
      setMessage(String((err as Error).message).includes('400') ? 'That is not a usable picture (JPEG, PNG, GIF or WebP, up to 10 MB)' : 'Could not upload the cover');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <form className="bk-detailsform" data-testid="book-details-form" onSubmit={(event) => event.preventDefault()} aria-label="Book details">
      <div className="bk-df-cover">
        <div className="bk-cover">
          <BookCover book={book} rounded="none" />
        </div>
        <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/gif,image/webp" hidden aria-label="Cover picture" onChange={(event) => void pickCover(event.target.files?.[0])} />
        <button type="button" className="lh-tool sm" onClick={() => fileRef.current?.click()} data-testid="change-cover">
          <LineIcon name="upload" inherit size={14} aria-hidden="true" />
          Change cover
        </button>
      </div>
      <label>
        <span>Title</span>
        <input type="text" value={draft.title} maxLength={500} onChange={(e) => change('title', e.target.value)} aria-invalid={!draft.title.trim()} autoFocus />
      </label>
      <label>
        <span>Author</span>
        <input type="text" value={draft.author} maxLength={500} onChange={(e) => change('author', e.target.value)} />
      </label>
      <div className="bk-df-row">
        <label className="grow">
          <span>Series</span>
          <input type="text" value={draft.series} maxLength={500} onChange={(e) => change('series', e.target.value)} placeholder="None" />
        </label>
        <label className="num">
          <span>Number</span>
          <input type="number" inputMode="decimal" min={0} step="any" value={draft.seriesIndex} onChange={(e) => change('seriesIndex', e.target.value)} aria-label="Number in the series" disabled={!draft.series.trim()} />
        </label>
      </div>
      <label>
        <span>Language</span>
        <input type="text" value={draft.language} maxLength={35} onChange={(e) => change('language', e.target.value)} placeholder="en, nl, fr ..." autoCapitalize="none" spellCheck={false} />
      </label>
      <div className="bk-df-foot">
        <span className="bk-note" role="status" aria-live="polite" data-state={status}>
          {!draft.title.trim() ? 'A title is needed' : status === 'saving' ? 'Saving...' : status === 'saved' ? 'Saved' : status === 'error' ? message : 'Changes save as you type'}
        </span>
        <button type="button" className="lh-tool sm" onClick={onDone}>
          Done
        </button>
      </div>
    </form>
  );
}
