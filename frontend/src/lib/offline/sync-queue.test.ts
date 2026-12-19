/**
 * @file sync-queue.test.ts
 * @description Tests that the offline queue replays with a token renewed first, and that nothing is sent or dropped while signed out or offline.
 * Used by: Vitest.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearToken, getToken, setToken } from '@/api/session';
import { KEYS } from '@/lib/storage-keys';
import { enqueue, flushSyncQueue, getSyncQueueLength } from './sync-queue';

const token = (inMs: number, tag: string) => {
  const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  return `${b64({ alg: 'HS256' })}.${b64({ exp: Math.floor((Date.now() + inMs) / 1000), tag })}.sig`;
};
const DAY = 24 * 3600_000;
const reply = (status: number, body: unknown = {}) => new Response(status === 204 ? null : JSON.stringify(body), { status });

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  localStorage.clear();
  clearToken();
  vi.clearAllMocks();
  vi.stubGlobal('fetch', fetchMock);
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
});

const queued = () => JSON.parse(localStorage.getItem(KEYS.syncQueue) ?? '[]') as { id: string; type: string }[];

describe('flushSyncQueue', () => {
  it('replays a queue that waited past the token with a renewed token', async () => {
    setToken(token(-DAY, 'stale'));
    enqueue({ id: 'bookmark-abc123def456ghi', type: 'set-bookmark', payload: { entryId: 'abc123def456ghi', starred: true } });
    enqueue({ id: 'read-xyz987', type: 'mark-read', payload: { entryId: 'xyz987' } });
    const fresh = token(14 * DAY, 'fresh');
    fetchMock.mockImplementation(async (url) => (String(url).endsWith('/auth-refresh') ? reply(200, { token: fresh, record: { email: 'a@b.c' } }) : reply(204)));

    await flushSyncQueue();

    const calls = fetchMock.mock.calls.map(([url, init]) => ({ url: String(url), method: init?.method, auth: new Headers(init?.headers).get('Authorization'), body: init?.body }));
    expect(calls[0]).toMatchObject({ url: '/api/collections/users/auth-refresh' });
    expect(calls[1]).toMatchObject({ url: '/v1/entries/abc123def456ghi/bookmark', method: 'PUT', auth: `Bearer ${fresh}`, body: JSON.stringify({ starred: true }) });
    expect(calls[2]).toMatchObject({ url: '/v1/entries', method: 'PUT', auth: `Bearer ${fresh}`, body: JSON.stringify({ entry_ids: ['xyz987'], status: 'read' }) });
    expect(getToken()).toBe(fresh);
    expect(getSyncQueueLength()).toBe(0);
  });

  it('renews on a 401 and replays the item once', async () => {
    setToken(token(5 * DAY, 'revoked'));
    enqueue({ id: 'read-xyz987', type: 'mark-read', payload: { entryId: 'xyz987' } });
    const fresh = token(14 * DAY, 'fresh');
    fetchMock.mockImplementation(async (url, init) => {
      if (String(url).endsWith('/auth-refresh')) return reply(200, { token: fresh, record: { email: 'a@b.c' } });
      return new Headers(init?.headers).get('Authorization') === `Bearer ${fresh}` ? reply(204) : reply(401);
    });
    await flushSyncQueue();
    expect(getSyncQueueLength()).toBe(0);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('keeps every item and sends nothing when signed out', async () => {
    enqueue({ id: 'read-xyz987', type: 'mark-read', payload: { entryId: 'xyz987' } });
    await flushSyncQueue();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(queued()).toHaveLength(1);
  });

  it('keeps every item when the server refuses to renew the token (the session ends)', async () => {
    setToken(token(-DAY, 'stale'));
    enqueue({ id: 'read-a', type: 'mark-read', payload: { entryId: 'a' } });
    enqueue({ id: 'read-b', type: 'mark-read', payload: { entryId: 'b' } });
    fetchMock.mockImplementation(async () => reply(401));
    await flushSyncQueue();
    expect(getToken()).toBeNull();
    expect(queued().map((q) => q.id)).toEqual(['read-a', 'read-b']);
    // Signing in again sends them.
    setToken(token(14 * DAY, 'again'));
    fetchMock.mockReset();
    fetchMock.mockImplementation(async () => reply(204));
    await flushSyncQueue();
    expect(getSyncQueueLength()).toBe(0);
  });

  it('keeps the items and the token while offline', async () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    const stale = token(-DAY, 'stale');
    setToken(stale);
    enqueue({ id: 'read-a', type: 'mark-read', payload: { entryId: 'a' } });
    await flushSyncQueue();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(getToken()).toBe(stale);
    expect(getSyncQueueLength()).toBe(1);
  });

  it('keeps an item whose send failed on the network and sends the rest', async () => {
    setToken(token(5 * DAY, 'ok'));
    enqueue({ id: 'read-a', type: 'mark-read', payload: { entryId: 'a' } });
    enqueue({ id: 'read-b', type: 'mark-read', payload: { entryId: 'b' } });
    let n = 0;
    fetchMock.mockImplementation(async () => {
      if (n++ === 0) throw new TypeError('Failed to fetch');
      return reply(204);
    });
    await flushSyncQueue();
    expect(queued().map((q) => q.id)).toEqual(['read-a']);
  });
});
