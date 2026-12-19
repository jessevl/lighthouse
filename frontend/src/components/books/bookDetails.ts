/**
 * @file bookDetails.ts
 * @description The pure rule behind the details form: what to send when the draft differs from the book. Only changed fields go; an empty title or a number that is not a positive number is not sent (the number blank means none, 0); a series cleared clears its number.
 * Used by: BookDetailsForm.
 */
import type { Book, BookEdit } from '@/types/api';

export interface BookDraft {
  title: string;
  author: string;
  series: string;
  /** What the number field holds ("" for none). */
  seriesIndex: string;
  language: string;
}

/** The edit that turns `book` into `draft`, or null when there is nothing to save. */
export function editPatch(book: Book, draft: BookDraft): BookEdit | null {
  const patch: BookEdit = {};
  const title = draft.title.trim();
  if (title && title !== book.title) patch.title = title;
  if (draft.author.trim() !== (book.author || '')) patch.author = draft.author.trim();
  const series = draft.series.trim();
  if (series !== (book.series || '')) patch.series = series;
  if (series) {
    const raw = draft.seriesIndex.trim();
    const index = raw === '' ? 0 : Number(raw);
    if (Number.isFinite(index) && index >= 0 && index !== (book.series_index ?? 0)) patch.series_index = index;
  }
  if (draft.language.trim() !== (book.language || '')) patch.language = draft.language.trim();
  return Object.keys(patch).length > 0 ? patch : null;
}
