import { describe, expect, it } from 'vitest';
import { CACHES, KEYS, RETIRED_KEYS, dropRetiredKeys } from './storage-keys';

describe('KEYS', () => {
  it('are unique and all live under the lighthouse- prefix', () => {
    const values = Object.values(KEYS);
    expect(new Set(values).size).toBe(values.length);
    for (const v of values) expect(v.startsWith('lighthouse-')).toBe(true);
  });
});

describe('CACHES', () => {
  it('names the Cache Storage caches', () => {
    expect(CACHES.offline).toBe('lighthouse-offline');
    expect(CACHES.epubLocations).toBe('lighthouse-epub-locations');
  });
});

describe('RETIRED_KEYS', () => {
  it('are not declared, and dropRetiredKeys removes each', () => {
    const live = new Set<string>(Object.values(KEYS));
    expect(RETIRED_KEYS.filter((k) => live.has(k))).toEqual([]);
    const removed: string[] = [];
    dropRetiredKeys({ removeItem: (k) => void removed.push(k) });
    expect(removed).toEqual([...RETIRED_KEYS]);
  });
});
