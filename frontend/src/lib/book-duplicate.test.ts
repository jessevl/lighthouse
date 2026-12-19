/**
 * @file book-duplicate.test.ts
 * @description The duplicate rules of a dropped EPUB: same size, or same title and author (case, accents and punctuation aside).
 */
import { describe, expect, it } from 'vitest';
import type { Book } from '@/types/api';
import { sameFileBook, sameTitleBook } from './book-duplicate';

const book = (id: string, title: string, author: string, file_size = 1000): Book => ({ id, title, author, file_size }) as Book;

describe('sameFileBook', () => {
  it('finds the book of the same size', () => {
    expect(sameFileBook([book('a', 'A', 'x', 10), book('b', 'B', 'y', 20)], { size: 20 })?.id).toBe('b');
  });
  it('matches nothing for another size or an empty file', () => {
    expect(sameFileBook([book('a', 'A', 'x', 0)], { size: 0 })).toBeNull();
    expect(sameFileBook([book('a', 'A', 'x', 10)], { size: 11 })).toBeNull();
  });
});

describe('sameTitleBook', () => {
  it('matches the title and author ignoring case, accents and punctuation', () => {
    const old = book('a', 'Pride and Prejudice', 'Jane Austen');
    expect(sameTitleBook([old], { id: 'n', title: 'PRIDE and  prejudice.', author: 'jane austen' })?.id).toBe('a');
    expect(sameTitleBook([book('a', 'Café', 'Zoë')], { id: 'n', title: 'Cafe', author: 'Zoe' })?.id).toBe('a');
  });
  it('does not match the same title by another author, or the book itself', () => {
    const old = book('a', 'Emma', 'Jane Austen');
    expect(sameTitleBook([old], { id: 'n', title: 'Emma', author: 'Someone Else' })).toBeNull();
    expect(sameTitleBook([old], { id: 'a', title: 'Emma', author: 'Jane Austen' })).toBeNull();
  });
});
