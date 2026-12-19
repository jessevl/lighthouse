/**
 * @file book-duplicate.ts
 * @description When a dropped EPUB is already in the library: the same file (the library keeps no hash, so the same size in bytes)
 * or, once the server has read its metadata, the same title and author. Pure, so the drop's rule is tested.
 * Used by: components/books/BooksView.
 */
import type { Book } from '@/types/api';

const norm = (text: string): string => text.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** The book that is byte for byte the size of the file (an empty file matches nothing). */
export function sameFileBook(books: readonly Book[], file: { size: number }): Book | null {
  return file.size > 0 ? (books.find((b) => b.file_size === file.size) ?? null) : null;
}

/** An older book with the same title and author as the one just added (a title alone is not enough: two books can share it). */
export function sameTitleBook(books: readonly Book[], added: Pick<Book, 'id' | 'title' | 'author'>): Book | null {
  const title = norm(added.title);
  if (!title) return null;
  const author = norm(added.author);
  return books.find((b) => b.id !== added.id && norm(b.title) === title && norm(b.author) === author) ?? null;
}
