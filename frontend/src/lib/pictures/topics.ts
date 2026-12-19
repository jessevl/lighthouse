/**
 * @file topics.ts
 * @description Which clay object a story without a picture shows. The topic comes from the story's own words: its tags first, then the name of its folder, then its title, each matched against a short word list per topic. With no match the feed keeps one topic, chosen from its id, so a feed always looks like itself. Each topic owns a small family of objects (at least three, built from the objects already drawn), and a page picks from it so that no object repeats down the page: title words choose first (a galaxy gets the telescope, a cell the microscope), then the rest of the family in turn. Everything is deterministic, seeded by the story's id. Pure, and kept apart from the drawings so a place can ask for its picture without loading the clay chunk.
 *
 * Used by: components/pictures/Pictures (StoryCanvas), components/edition/pageObjectsModel, lib/pictures/storyRef.
 */

import { hashId } from '@/lib/id-hash';

export const TOPICS = ['science', 'tech', 'books', 'music', 'travel', 'world', 'space', 'nature', 'food', 'money', 'sport', 'design', 'photo', 'other'] as const;
export type Topic = (typeof TOPICS)[number];

/** Every object a story can show: the fourteen drawn for stories, the science family, and objects the empty states and ways in already drew. */
export const STORY_OBJECTS = [
  'tech', 'science', 'food', 'world', 'money', 'sport', 'music', 'design', 'books', 'nature', 'travel', 'space', 'photo', 'paper',
  'telescope', 'microscope', 'magnet', 'fossil', 'cup',
  'keys', 'tv', 'radio', 'shelf', 'highlighter', 'bookStack', 'gramophone', 'recordCrate', 'tote', 'postbox', 'letterbox', 'folded', 'letterCrate', 'popcorn', 'lamp', 'basket', 'lens',
] as const;
export type StoryObject = (typeof STORY_OBJECTS)[number];

/** The objects of each topic, the topic's own first. */
const FAMILIES: Readonly<Record<Topic, readonly StoryObject[]>> = {
  science: ['science', 'telescope', 'microscope', 'magnet', 'fossil'],
  tech: ['tech', 'keys', 'tv', 'radio'],
  books: ['books', 'shelf', 'highlighter', 'bookStack'],
  music: ['music', 'gramophone', 'radio', 'recordCrate'],
  travel: ['travel', 'tote', 'postbox'],
  world: ['world', 'paper', 'letterbox'],
  space: ['space', 'telescope', 'radio'],
  nature: ['nature', 'fossil', 'basket'],
  food: ['food', 'cup', 'tote'],
  money: ['money', 'letterCrate', 'keys'],
  sport: ['sport', 'popcorn', 'tv'],
  design: ['design', 'lamp', 'paper'],
  photo: ['photo', 'tv', 'lens'],
  other: ['paper', 'folded', 'letterbox'],
};

export const familyOf = (topic: Topic): readonly StoryObject[] => FAMILIES[topic];

/** Words that name a topic. An entry ending in `*` matches any word that starts with it. */
const TOPIC_WORDS: Readonly<Record<Exclude<Topic, 'other'>, readonly string[]>> = {
  science: ['science', 'sciences', 'scientist*', 'physics', 'chemistry', 'biology', 'research', 'quantum', 'cell', 'cells', 'dna', 'genetic*', 'genome', 'lab', 'laboratory', 'experiment*', 'fossil*', 'superconductor*', 'magnet*', 'microscop*', 'particle*'],
  tech: ['tech', 'technology', 'software', 'hardware', 'computing', 'computer*', 'ai', 'programming', 'code', 'coding', 'developer*', 'linux', 'security', 'hacker*', 'hacking', 'cyber*', 'internet', 'web', 'app', 'apps', 'android', 'ios', 'iphone', 'gadget*', 'startup*', 'cloud', 'data', 'chip', 'chips', 'robot*', 'browser*'],
  books: ['book', 'books', 'reading', 'literature', 'literary', 'author*', 'novel*', 'fiction', 'poetry', 'poem*', 'essay*', 'library', 'libraries', 'culture', 'writer*', 'writing', 'publishing'],
  music: ['music', 'album*', 'song*', 'band', 'bands', 'concert*', 'guitar', 'jazz', 'piano', 'vinyl', 'singer*', 'playlist*', 'rock', 'orchestra', 'musician*'],
  travel: ['travel*', 'trip', 'trips', 'flight*', 'airline*', 'airport*', 'hotel*', 'tourism', 'tourist*', 'train', 'trains', 'railway*', 'journey*', 'holiday*', 'destination*', 'hiking'],
  world: ['world', 'politic*', 'election*', 'government*', 'war', 'europe*', 'asia', 'africa', 'president*', 'minister*', 'parliament*', 'international', 'global', 'diplomat*', 'news'],
  space: ['space', 'nasa', 'rocket*', 'orbit*', 'moon', 'mars', 'planet*', 'galax*', 'telescope*', 'astronom*', 'asteroid*', 'satellite*', 'comet*', 'cosmos', 'cosmic', 'jupiter', 'saturn', 'juno', 'webb'],
  nature: ['nature', 'climate', 'environment*', 'wildlife', 'forest*', 'ocean*', 'weather', 'plant', 'plants', 'tree', 'trees', 'garden*', 'biodiversity', 'birds', 'conservation', 'ecology', 'glacier*'],
  food: ['food', 'recipe*', 'cooking', 'cook', 'chef*', 'restaurant*', 'soup', 'soups', 'bake', 'baking', 'dinner', 'lunch', 'breakfast', 'coffee', 'tea', 'wine', 'eating', 'kitchen'],
  money: ['money', 'finance', 'financial', 'market', 'markets', 'stock', 'stocks', 'economy', 'economic*', 'bank', 'banks', 'banking', 'invest*', 'inflation', 'tax', 'taxes', 'crypto', 'bitcoin', 'business', 'price', 'prices', 'funding'],
  sport: ['sport', 'sports', 'football', 'soccer', 'tennis', 'basketball', 'baseball', 'nba', 'nfl', 'olympic*', 'cricket', 'golf', 'rugby', 'racing', 'marathon', 'league', 'champion*', 'cycling', 'athlete*'],
  design: ['design', 'designer*', 'architecture', 'art', 'arts', 'typography', 'typeface*', 'ux', 'ui', 'interface*', 'font', 'fonts', 'creative', 'illustration*', 'interior*'],
  photo: ['photo', 'photos', 'photography', 'photograph*', 'camera*', 'portrait*', 'lens', 'lenses'],
};

/** Title words that choose an object inside a family (a galaxy gets the telescope). Only used for objects the story's topic owns. */
const OBJECT_WORDS: Readonly<Partial<Record<StoryObject, readonly string[]>>> = {
  telescope: ['galax*', 'telescope*', 'webb', 'astronom*', 'nebula*'],
  microscope: ['cell', 'cells', 'microscop*', 'bacteri*', 'virus*', 'dna', 'microbe*'],
  fossil: ['fossil*', 'jurassic', 'dinosaur*', 'ancient', 'archaeolog*', 'prehistoric'],
  magnet: ['magnet*', 'superconductor*'],
  radio: ['radio', 'broadcast*', 'podcast*'],
  tv: ['tv', 'television', 'streaming', 'netflix'],
  gramophone: ['vinyl', 'record', 'records', 'album*'],
  recordCrate: ['archive*', 'collection*'],
  keys: ['password*', 'login', 'encryption', 'keys'],
  postbox: ['mail', 'letter', 'letters'],
  letterbox: ['newsletter*', 'email'],
  tote: ['bag', 'bags', 'shopping', 'shop'],
  highlighter: ['quote', 'quotes', 'essay*', 'highlight*'],
  shelf: ['library', 'shelf', 'shelves'],
  popcorn: ['movie', 'movies', 'cinema', 'film', 'films'],
  lamp: ['lamp', 'lighting'],
  cup: ['coffee', 'tea', 'cafe'],
};

const wordsOf = (text: string): string[] => text.toLowerCase().match(/[a-z]+/g) ?? [];

const hit = (word: string, list: readonly string[]): boolean => list.some((w) => (w.endsWith('*') ? word.startsWith(w.slice(0, -1)) : word === w));

/** The topic whose words `text` matches most; ties go to the topic listed first. */
function best(text: string): Topic | null {
  const words = wordsOf(text);
  if (!words.length) return null;
  let top: Topic | null = null;
  let most = 0;
  for (const topic of TOPICS) {
    if (topic === 'other') continue;
    const list = TOPIC_WORDS[topic];
    const n = words.filter((w) => hit(w, list)).length;
    if (n > most) {
      most = n;
      top = topic;
    }
  }
  return top;
}

/** A small integer hash of a number or a record id: the same input always gives the same output, and neighbours spread out. */
export function spread(n: number | string): number {
  let x = Math.imul(Math.trunc(typeof n === 'string' ? hashId(n) : n) ^ 0x9e3779b9, 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return (x ^ (x >>> 16)) >>> 0;
}

/** What a story is known by for its picture. */
export interface StoryRef {
  id: string;
  title: string;
  tags?: readonly string[];
  folderName?: string;
  feedId: string;
}

/** The topic of a story: tags, then the folder's name, then the title; with no match, one topic for the whole feed. */
export function topicOf({ title, tags, folderName, feedId }: Omit<StoryRef, 'id'>): Topic {
  return best((tags ?? []).join(' ')) ?? best(folderName ?? '') ?? best(title) ?? (TOPICS[spread(feedId) % TOPICS.length] as Topic);
}

/** A story of a page, with its topic. */
export interface PageStory {
  id: string;
  topic: Topic;
  title: string;
}

/**
 * The objects for the stories of one page, in the same order. Title words choose first; the rest take their family in turn, starting at a place the story's id sets. An object is not used twice on a page (nor twice with `exclude`) while the family has one left; when a topic has more stories than objects the least used comes round again.
 */
export function pickObjects(page: readonly PageStory[], exclude: readonly StoryObject[] = []): StoryObject[] {
  const uses = new Map<StoryObject, number>();
  for (const o of exclude) uses.set(o, (uses.get(o) ?? 0) + 1);
  const picked: (StoryObject | undefined)[] = page.map(() => undefined);
  const take = (i: number, o: StoryObject) => {
    picked[i] = o;
    uses.set(o, (uses.get(o) ?? 0) + 1);
  };
  page.forEach((story, i) => {
    const words = wordsOf(story.title);
    const named = FAMILIES[story.topic].find((o) => !uses.has(o) && hit2(words, OBJECT_WORDS[o]));
    if (named) take(i, named);
  });
  page.forEach((story, i) => {
    if (picked[i]) return;
    const family = FAMILIES[story.topic];
    const start = spread(story.id) % family.length;
    let choice: StoryObject | undefined;
    let least = Infinity;
    for (let k = 0; k < family.length; k++) {
      const o = family[(start + k) % family.length] as StoryObject;
      const n = uses.get(o) ?? 0;
      if (n < least) {
        least = n;
        choice = o;
      }
    }
    take(i, choice ?? (family[0] as StoryObject));
  });
  return picked as StoryObject[];
}

const hit2 = (words: readonly string[], list: readonly string[] | undefined): boolean => !!list && words.some((w) => hit(w, list));

/** The object for one story on its own (a list row, the player, the article). */
export function objectFor(story: StoryRef): StoryObject {
  return pickObjects([{ id: story.id, topic: topicOf(story), title: story.title }])[0] as StoryObject;
}

/** A story's small variation, 0 to 5: the same story always draws the same details (how many coins, a phone or not). */
export const seedOf = (id: string): number => spread(id) % 6;

/** The part of a card a section's object is chosen from. */
type SectionCard = StoryRef & { picture: string | null };

/**
 * The object an Opener shows large in its head: the section's own topic, read from the folder's name, and not one of the objects the section's stories without a picture show on its pages that day (while its family has another). `null` when the edition has no such section. Deterministic.
 */
export function sectionOpenerObject(
  sections: readonly { id: string; title: string; folderId: string | null; storyIds: readonly string[] }[],
  cards: Readonly<Record<string, SectionCard | undefined>>,
  sectionId: string,
  alsoUsed: readonly StoryObject[] = [],
): StoryObject | null {
  const section = sections.find((s) => s.id === sectionId);
  if (!section) return null;
  const stories: PageStory[] = [];
  for (const id of section.storyIds) {
    const card = cards[id];
    if (card && !card.picture) stories.push({ id: card.id, topic: topicOf(card), title: card.title });
  }
  const used = [...pickObjects(stories), ...alsoUsed];
  const feedId = section.folderId ?? '';
  const topic = topicOf({ title: section.title, folderName: section.title, feedId });
  return pickObjects([{ id: feedId, topic, title: section.title }], used)[0] ?? null;
}
