import { beforeEach, describe, expect, it } from 'vitest';
import { getQueueItems } from './sync-queue';
import { isOfflineFailure, mergeWaiting, newKeepId, pendingKeepIds, queuedKeepAdds, queueKeepAdd, queueKeepEdit, queueKeepRemove } from './keep-queue';

beforeEach(() => localStorage.clear());

describe('newKeepId', () => {
  it('is 15 lowercase letters or digits', () => {
    for (let i = 0; i < 20; i++) expect(newKeepId()).toMatch(/^[a-z0-9]{15}$/);
  });
});

describe('isOfflineFailure', () => {
  it('is true for a network error and false for an answer from the server', () => {
    expect(isOfflineFailure(new TypeError('Failed to fetch'))).toBe(true);
    expect(isOfflineFailure(new Error('API Error 400: bad'))).toBe(false);
  });
});

describe('the keep queue', () => {
  it('merges an edit into an add that has not been sent', () => {
    queueKeepAdd('entry', 'e1', 'h1', { text: 'quote', color: 'yellow' });
    queueKeepEdit('entry', 'e1', 'h1', { color: 'blue', note: 'n' });
    const items = getQueueItems();
    expect(items).toHaveLength(1);
    expect(items[0].type === 'keep-add' && items[0].payload.data).toMatchObject({ text: 'quote', color: 'blue', note: 'n' });
  });
  it('merges edits of a highlight that is already on the server', () => {
    queueKeepEdit('book', 'b1', 'h2', { color: 'green' });
    queueKeepEdit('book', 'b1', 'h2', { note: 'later' });
    const items = getQueueItems();
    expect(items).toHaveLength(1);
    expect(items[0].type === 'keep-edit' && items[0].payload.patch).toEqual({ color: 'green', note: 'later' });
  });
  it('drops an add that is removed before it was sent, and sends the removal of a stored one', () => {
    queueKeepAdd('bookmark', 'b1', 'm1', { cfi: 'x' });
    queueKeepRemove('bookmark', 'b1', 'm1');
    expect(getQueueItems()).toHaveLength(0);
    queueKeepEdit('entry', 'e1', 'h3', { note: 'x' });
    queueKeepRemove('entry', 'e1', 'h3');
    expect(getQueueItems().map((q) => q.type)).toEqual(['keep-remove']);
  });
  it('says what still waits', () => {
    queueKeepAdd('entry', 'e1', 'h1', { text: 'a' });
    queueKeepEdit('book', 'b1', 'h2', { note: 'n' });
    queueKeepRemove('entry', 'e1', 'h9');
    expect(pendingKeepIds().sort()).toEqual(['h1', 'h2']);
  });
});

describe('queuedKeepAdds', () => {
  it('lists the adds of one story, with a later edit folded in, so a reload can redraw them', () => {
    queueKeepAdd('entry', 'e1', 'h1', { text: 'quote', color: 'yellow' });
    queueKeepEdit('entry', 'e1', 'h1', { color: 'blue' });
    queueKeepAdd('entry', 'e2', 'h2', { text: 'other' });
    queueKeepAdd('book', 'e1', 'h3', { text: 'a book' });
    const rows = queuedKeepAdds('entry', 'e1');
    expect(rows.map((r) => r.id)).toEqual(['h1']);
    expect(rows[0].data).toMatchObject({ text: 'quote', color: 'blue' });
  });
});

describe('mergeWaiting', () => {
  const row = (id: string, at: string) => ({ id, created_at: at });
  it('keeps what waits to be sent, hides what waits to be removed, newest first', () => {
    queueKeepAdd('entry', 'e', 'local', { text: 'x' });
    queueKeepRemove('entry', 'e', 'gone');
    const merged = mergeWaiting([row('a', '2026-01-01T00:00:00Z'), row('gone', '2026-01-03T00:00:00Z')], [row('local', '2026-01-02T00:00:00Z'), row('stale', '2026-01-05T00:00:00Z')]);
    expect(merged.map((h) => h.id)).toEqual(['local', 'a']);
  });
});
