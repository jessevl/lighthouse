/**
 * @file emptyScenes.test.ts
 * @description The mapping from places to clay objects: every empty state of the small lists names the object the plan gives it, and every scene name is one the empties module can draw. Read from the source, so a place that loses or changes its scene fails here.
 */
import { describe, expect, it } from 'vitest';
import { EMPTY_SCENES, PLACE_OBJECTS } from './emptyScenes';
import { OBJECTS } from '@/components/pictures/scenes/empties';

const sources = import.meta.glob('../../components/**/*.tsx', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const source = (file: string): string => {
  const hit = Object.entries(sources).find(([path]) => path.endsWith(`/components/${file}`));
  if (!hit) throw new Error(`no source for ${file}`);
  return hit[1];
};

/** [file, the empty state's title as written in the source, its object]. */
const MAPPING: readonly (readonly [string, string, string])[] = [
  ['listen/NewView.tsx', "'No new episodes'", 'mat'],
  ['listen/Downloaded.tsx', '"Nothing downloaded"', 'basket'],
  ['listen/History.tsx', '"Nothing played yet"', 'recordCrate'],
  ['player/NowPlaying.tsx', '"Nothing is playing"', 'phones'],
  ['listen/ManageShows.tsx', '"No shows yet"', 'gramophone'],
  ['listen/ShowPage.tsx', '"Show not found"', 'gramophone'],
  ['watch/NewGrid.tsx', "'No new videos'", 'reel'],
  ['watch/WatchHistory.tsx', '"Nothing watched yet"', 'popcorn'],
  ['watch/ChannelPage.tsx', '"No such channel"', 'aerial'],
  ['watch/ChannelPage.tsx', '"No channels yet"', 'aerial'],
  ['watch/VideoPage.tsx', '"Could not open that video"', 'tv'],
  ['entries/EntryList.tsx', 'kind="feed"', 'cubby'],
  ['books/BooksView.tsx', '"No books match"', 'lens'],
  ['books/BooksView.tsx', '"Nothing is saved on this device yet."', 'reader'],
];

describe('the empty states of the small lists', () => {
  it.each(MAPPING)('%s %s shows the %s', (file, marker, object) => {
    const text = source(file);
    const at = text.indexOf(marker);
    expect(at, `${marker} in ${file}`).toBeGreaterThan(-1);
    // The scene sits on the same tag as the title (or the kind), a few lines at most from it.
    const tag = text.slice(Math.max(0, text.lastIndexOf('<EmptyState', at)), at + marker.length + 60);
    expect(tag).toContain(`scene="${object}"`);
  });
});

describe('scene names', () => {
  it('are all drawn', () => {
    for (const name of [...EMPTY_SCENES, ...PLACE_OBJECTS]) expect(OBJECTS[name], name).toBeTypeOf('function');
  });

  it('name each object once', () => {
    const all = [...EMPTY_SCENES, ...PLACE_OBJECTS];
    expect(new Set(all).size).toBe(all.length);
  });
});
