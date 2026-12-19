/**
 * @file parts.test.ts
 * @description The player's meta line for a story read aloud says the voice is the server's while it is made, never
 * that it is prepared on this device.
 */
import { describe, expect, it } from 'vitest';
import { metaLine } from './parts';
import type { PlayerState } from '@/lib/player/types';

const story = { kind: 'story', entry: { feed: { title: 'Circuit Notes' } }, position: 0, duration: 0, rate: 1 } as unknown as PlayerState;

describe('metaLine', () => {
  it('says the server is voicing a story until its first passage plays', () => {
    expect(metaLine(story, { paragraph: null })).toBe('Circuit Notes · read aloud · voicing on your server');
    expect(metaLine(story, { paragraph: { at: 4, of: 11 } })).toBe('Circuit Notes · read aloud · paragraph 4 of 11');
  });
});
