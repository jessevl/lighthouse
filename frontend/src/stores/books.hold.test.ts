/**
 * @file books.hold.test.ts
 * @description A copy uploaded with `hold` waits in heldBooks, outside books and the count, until released, so no view shows it while "Already in your library" is asked.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Book } from '@/types/api';

vi.mock('@/api/client', async (orig) => {
  const mod = await orig<typeof import('@/api/client')>();
  return { ...mod, api: { ...mod.api, uploadBook: vi.fn(async () => ({ id: 'new', title: 'T', author: 'A' }) as Book) } };
});

import { useBooksStore } from './books';

describe('uploadBook hold', () => {
  beforeEach(() => useBooksStore.setState({ books: [], total: 0, heldBooks: [] }));

  it('keeps a held copy out of the library until it is released', async () => {
    await useBooksStore.getState().uploadBook(new File(['x'], 'a.epub'), true);
    expect(useBooksStore.getState().books).toEqual([]);
    expect(useBooksStore.getState().total).toBe(0);
    useBooksStore.getState().releaseBook('new');
    expect(useBooksStore.getState().books.map((b) => b.id)).toEqual(['new']);
    expect(useBooksStore.getState().total).toBe(1);
    expect(useBooksStore.getState().heldBooks).toEqual([]);
  });

  it('adds a book straight away by default', async () => {
    await useBooksStore.getState().uploadBook(new File(['x'], 'a.epub'));
    expect(useBooksStore.getState().books.map((b) => b.id)).toEqual(['new']);
  });
});
