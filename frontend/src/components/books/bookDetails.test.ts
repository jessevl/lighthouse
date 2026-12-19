/**
 * @file bookDetails.test.ts
 * @description What the details form sends: only what changed, never an empty title, a blank number as none.
 */
import { describe, expect, it } from 'vitest';
import type { Book } from '@/types/api';
import { editPatch, type BookDraft } from './bookDetails';

const book = { id: '1', title: 'Hound', author: 'Doyle', language: 'en', series: 'Holmes', series_index: 2 } as Book;
const same: BookDraft = { title: 'Hound', author: 'Doyle', series: 'Holmes', seriesIndex: '2', language: 'en' };

describe('editPatch', () => {
  it('sends nothing when nothing changed', () => {
    expect(editPatch(book, same)).toBeNull();
  });
  it('sends only the changed fields, trimmed', () => {
    expect(editPatch(book, { ...same, title: '  The Hound ', language: 'nl' })).toEqual({ title: 'The Hound', language: 'nl' });
  });
  it('never sends an empty title', () => {
    expect(editPatch(book, { ...same, title: '   ' })).toBeNull();
  });
  it('reads a blank number as none and a half as 0.5', () => {
    expect(editPatch(book, { ...same, seriesIndex: '' })).toEqual({ series_index: 0 });
    expect(editPatch(book, { ...same, seriesIndex: '0.5' })).toEqual({ series_index: 0.5 });
    expect(editPatch(book, { ...same, seriesIndex: 'x' })).toBeNull();
  });
  it('clearing the series sends it empty and no number', () => {
    expect(editPatch(book, { ...same, series: '', seriesIndex: '2' })).toEqual({ series: '' });
  });
});
