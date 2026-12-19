/**
 * @file card.ts
 * @description What the app needs of a story card beside the server's card itself (backend/internal/edition/card.go): when a story is a long read, and a stand-in Entry for opening a story whose server copy is gone. Pure.
 * Used by: why.ts, stores/edition, components/edition/TileMenu, routes/_app.
 */
import type { Entry, Feed } from '@/types/api';
import type { StoryCard } from './types';

/** A story of this many minutes or more is a long read. */
export const LONG_READ_MINUTES = 12;

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** An Entry good enough for the reader and the next-story card: the excerpt as the content, plus the link to the original. */
export function cardToEntry(card: StoryCard, status: Entry['status'] = 'unread'): Entry {
  return {
    id: card.id,
    user_id: '',
    feed_id: card.feedId,
    status,
    hash: '',
    title: card.title,
    url: card.url,
    comments_url: '',
    published_at: card.publishedAt,
    created_at: card.publishedAt,
    changed_at: card.publishedAt,
    content: card.excerpt ? `<p>${escapeHtml(card.excerpt)}</p>` : '',
    author: '',
    share_code: '',
    starred: false,
    reading_time: card.minutes,
    image_url: card.picture ?? undefined,
    enclosures: null,
    feed: { id: card.feedId, title: card.feedTitle } as Feed,
    tags: [],
  };
}
