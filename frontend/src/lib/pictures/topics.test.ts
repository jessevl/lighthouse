import { describe, expect, it } from 'vitest';
import { STORY_OBJECTS, TOPICS, familyOf, objectFor, pickObjects, sectionOpenerObject, seedOf, topicOf, type PageStory, type Topic } from './topics';

const story = (id: string, title: string, extra: { tags?: string[]; folderName?: string; feedId?: string } = {}) => ({ id, title, feedId: extra.feedId ?? '1', ...extra });

describe('topicOf', () => {
  it('reads the tags before the folder and the folder before the title', () => {
    expect(topicOf(story('1', 'A day at the match', { tags: ['Music'], folderName: 'Sport' }))).toBe('music');
    expect(topicOf(story('1', 'A day at the match', { tags: ['misc'], folderName: 'Sport' }))).toBe('sport');
    expect(topicOf(story('1', 'Juno flies past Io', { tags: [], folderName: 'Inbox' }))).toBe('space');
  });

  it('matches whole words and word starts, not pieces of words', () => {
    expect(topicOf(story('1', 'Astronomers find a galaxy', { feedId: '3' }))).toBe('space');
    // "art" must not match inside "party", nor "ai" inside "paid".
    const t = topicOf(story('1', 'Party paid for in cash', { feedId: '3' }));
    expect(t).not.toBe('design');
    expect(t).not.toBe('tech');
  });

  it('keeps one topic for a feed when nothing matches', () => {
    const a = topicOf(story('1', 'Mm', { feedId: '41' }));
    const b = topicOf(story('2', 'Hmm', { feedId: '41', folderName: 'Zzz' }));
    expect(a).toBe(b);
    expect(TOPICS).toContain(a);
  });

  it('gives different feeds different fallback topics', () => {
    const seen = new Set<Topic>();
    for (let feed = 1; feed <= 60; feed++) seen.add(topicOf(story('1', 'Mm', { feedId: String(feed) })));
    expect(seen.size).toBeGreaterThan(8);
  });
});

describe('families', () => {
  it('has at least three objects per topic except where the plan lists fewer, and every object is a known one', () => {
    for (const topic of TOPICS) {
      const family = familyOf(topic);
      expect(family.length).toBeGreaterThanOrEqual(3);
      family.forEach((o) => expect(STORY_OBJECTS).toContain(o));
      expect(new Set(family).size).toBe(family.length);
    }
  });
});

describe('pickObjects', () => {
  const sci = (id: string, title: string): PageStory => ({ id, topic: 'science', title });

  it('lets title words choose first', () => {
    const picked = pickObjects([
      sci('1', 'Webb finds a galaxy that should not exist yet'),
      sci('2', 'The cell that remembers being cold'),
      sci('3', 'A Jurassic seabed, found under a car park'),
      sci('4', 'Room-temperature superconductors, one year on'),
    ]);
    expect(picked).toEqual(['telescope', 'microscope', 'fossil', 'magnet']);
  });

  it('never uses an object twice on a page while the family has one left', () => {
    for (let base = 0; base < 40; base++) {
      const page = [0, 1, 2, 3, 4].map((i) => sci(String(base * 10 + i), 'A quiet title'));
      const picked = pickObjects(page);
      expect(new Set(picked).size).toBe(5);
    }
  });

  it('takes the least used object again once the family is used up', () => {
    const picked = pickObjects([0, 1, 2, 3, 4, 5, 6].map((i) => sci(String(i), 'Plain')));
    const counts = new Map<string, number>();
    picked.forEach((o) => counts.set(o, (counts.get(o) ?? 0) + 1));
    expect(Math.max(...counts.values())).toBe(2);
  });

  it('keeps clear of the objects it is told to exclude', () => {
    const picked = pickObjects([sci('7', 'Plain')], ['science', 'telescope', 'microscope', 'magnet']);
    expect(picked).toEqual(['fossil']);
  });

  it('is deterministic', () => {
    const page = [sci('5', 'Plain'), sci('6', 'Plain'), { id: '9', topic: 'food' as const, title: 'Soup' }];
    expect(pickObjects(page)).toEqual(pickObjects(page));
  });

  it('uses an object only from the story topic family', () => {
    const picked = pickObjects([{ id: '3', topic: 'food', title: 'A galaxy of soups' }]);
    expect(familyOf('food')).toContain(picked[0]);
  });
});

describe('objectFor and seedOf', () => {
  it('gives a story the same object and details every time', () => {
    const s = story('88', 'A quiet title about the sea', { folderName: 'Nature', feedId: '4' });
    expect(objectFor(s)).toBe(objectFor(s));
    expect(familyOf('nature')).toContain(objectFor(s));
    expect(seedOf('88')).toBe(seedOf('88'));
    expect(seedOf('88')).toBeGreaterThanOrEqual(0);
    expect(seedOf('88')).toBeLessThan(6);
  });
});

describe('sectionOpenerObject', () => {
  const card = (id: string, title: string, picture: string | null = null) => ({ id, title, feedId: '1', folderName: 'Science', picture });
  const sections = [{ id: 'folder:7', title: 'Science', folderId: '7', storyIds: ['1', '2', '3'] }];

  it('gives the section\'s topic object, not one its pictureless stories show', () => {
    const cards = { '1': card('1', 'Plain news'), '2': card('2', 'More news'), '3': card('3', 'Even more') };
    const used = pickObjects(['1', '2', '3'].map((id) => ({ id, topic: 'science' as const, title: cards[id as keyof typeof cards].title })));
    const object = sectionOpenerObject(sections, cards, 'folder:7');
    expect(familyOf('science')).toContain(object);
    expect(used).not.toContain(object);
  });

  it('is the same every time and null for a section the edition does not have', () => {
    const cards = { 1: card('1', 'a'), 2: card('2', 'b', 'x.jpg'), 3: card('3', 'c') };
    expect(sectionOpenerObject(sections, cards, 'folder:7')).toBe(sectionOpenerObject(sections, cards, 'folder:7'));
    expect(sectionOpenerObject(sections, cards, 'folder:9')).toBeNull();
  });
});
