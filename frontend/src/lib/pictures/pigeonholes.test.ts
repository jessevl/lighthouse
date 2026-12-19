/**
 * @file pigeonholes.test.ts
 * @description The pigeonholes' model: folders in server order, nine cubbies at most with the rest counted, envelopes capped at five, rows from the folder count, and the event that names the cubby which gained an envelope.
 */
import { describe, expect, it } from 'vitest';
import type { Category, Feed } from '@/types/api';
import { MAX_CUBBIES, MAX_ENVELOPES, pigeonholeEvent, pigeonholeModel } from './pigeonholes';

const folder = (id: string, title: string, position?: number) => ({ id, title, position }) as Category;
const feed = (folderId: string | null) => ({ category: folderId == null ? undefined : { id: folderId, title: '' } }) as unknown as Pick<Feed, 'category'>;
const hueOf = (id: string) => (Number(id) % 2 ? ('blue' as const) : ('teal' as const));

describe('pigeonholeModel', () => {
  it('lists folders in server order, then by title, with their sites and hue', () => {
    const m = pigeonholeModel([folder('1', 'Zeta', 1), folder('2', 'Alpha', 0), folder('3', 'Beta'), folder('4', 'Aardvark')], [feed('2'), feed('2'), feed('1')], hueOf);
    expect(m.cubbies.map((c) => c.name)).toEqual(['Alpha', 'Zeta', 'Aardvark', 'Beta']);
    expect(m.cubbies[0]).toMatchObject({ id: '2', sites: 2, envelopes: 2, hue: 'teal' });
    expect(m.totalSites).toBe(3);
    expect(m.rows).toBe(2);
  });

  it('caps the cubbies at nine and counts the rest, and the envelopes at five', () => {
    const folders = Array.from({ length: 12 }, (_, i) => folder(String(i + 1), `F${String(i).padStart(2, '0')}`, i));
    const m = pigeonholeModel(folders, Array.from({ length: 8 }, () => feed('1')), hueOf);
    expect(m.cubbies).toHaveLength(MAX_CUBBIES);
    expect(m.more).toBe(3);
    expect(m.rows).toBe(3);
    expect(m.cubbies[0]).toMatchObject({ sites: 8, envelopes: MAX_ENVELOPES });
  });

  it('has one row for a few folders and ignores feeds outside any folder', () => {
    const m = pigeonholeModel([folder('1', 'A')], [feed(null), feed('1')], hueOf);
    expect(m.rows).toBe(1);
    expect(m.totalSites).toBe(1);
  });
});

describe('pigeonholeEvent', () => {
  const a = pigeonholeModel([folder('1', 'A', 0), folder('2', 'B', 1)], [feed('1'), feed('2')], hueOf);
  it('names the cubby whose envelopes rose', () => {
    const b = pigeonholeModel([folder('1', 'A', 0), folder('2', 'B', 1)], [feed('1'), feed('2'), feed('2')], hueOf);
    expect(pigeonholeEvent(a, b)).toBe(1);
  });
  it('is -1 when nothing rose, when a folder is new, and once a cubby is full', () => {
    expect(pigeonholeEvent(a, a)).toBe(-1);
    expect(pigeonholeEvent({ ...a, cubbies: [] }, a)).toBe(-1);
    const full = pigeonholeModel([folder('1', 'A')], Array.from({ length: 5 }, () => feed('1')), hueOf);
    const fuller = pigeonholeModel([folder('1', 'A')], Array.from({ length: 6 }, () => feed('1')), hueOf);
    expect(pigeonholeEvent(full, fuller)).toBe(-1);
  });
});
