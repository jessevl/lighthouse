/**
 * @file storyRef.ts
 * @description What a story's picture is chosen from, taken from the two shapes a story has in the app: an edition's card and a stored entry. Pure. A card kept before cards carried tags and a folder name simply has none of them; its topic then comes from the title or the feed.
 *
 * Used by: components/edition/pageObjectsModel, components/edition/templates/parts, components/entries/EntryList, components/entries/ArticleCover, components/player/parts.
 */
import type { Entry } from '@/types/api';
import type { StoryCard } from '@/lib/edition/types';
import type { StoryRef } from './topics';

export function storyOfCard(card: StoryCard): StoryRef {
  return { id: card.id, title: card.title, tags: card.tags, folderName: card.folderName, feedId: card.feedId };
}

export function storyOfEntry(entry: Entry): StoryRef {
  return { id: entry.id, title: entry.title, tags: entry.tags, folderName: entry.feed?.category?.title, feedId: entry.feed_id };
}
