/**
 * @file pageObjectsModel.ts
 * @description Shares the clay objects out among the stories of one page: the page's stories that have no picture, each with its topic, go through `pickObjects` together, so no object repeats down the page. Pure. Kept apart from PageObjects, which loads this module (and with it the topic word lists) only once a page is shown.
 *
 * Used by: PageObjects (loaded on demand).
 */
import type { EditionPage, StoryCard } from '@/lib/edition/types';
import { storyOfCard } from '@/lib/pictures/storyRef';
import { pickObjects, topicOf, type PageStory, type StoryObject } from '@/lib/pictures/topics';

/** The object of each picture-less story of a page. */
export function objectsOfPage(page: EditionPage, cards: Record<string, StoryCard>): Map<string, StoryObject> {
  const stories: PageStory[] = [];
  for (const slot of page.slots) {
    const card = slot.storyId === null ? undefined : cards[slot.storyId];
    if (card && !card.picture) stories.push({ id: card.id, topic: topicOf(storyOfCard(card)), title: card.title });
  }
  const picked = pickObjects(stories);
  return new Map(stories.map((s, i) => [s.id, picked[i] as StoryObject]));
}
