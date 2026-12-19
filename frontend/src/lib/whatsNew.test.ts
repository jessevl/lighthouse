/**
 * @file whatsNew.test.ts
 * @vitest-environment jsdom
 * @description Tests Lighthouse's wiring of Frameer's What's new: the seen release is kept under its own storage key. The parsing is tested in Frameer.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { createWhatsNew } from '@frameer/lib/whatsNew';
import { KEYS } from './storage-keys';
import { bundledWhatsNew } from './whatsNew';

describe('whatsNew', () => {
  beforeEach(() => localStorage.clear());

  it('has nothing to show in a build without notes', () => {
    expect(bundledWhatsNew().release.notes).toEqual([]);
    expect(bundledWhatsNew().hasUnseen()).toBe(false);
  });

  it('remembers the release whose notes were opened, under its own key', () => {
    const release = createWhatsNew({ seenKey: KEYS.whatsNewSeen, version: '0.1.4', notes: btoa('feat: a thing') });
    expect(release.hasUnseen()).toBe(true);
    release.markSeen();
    expect(localStorage.getItem(KEYS.whatsNewSeen)).toBe('0.1.4');
    expect(release.hasUnseen()).toBe(false);
    expect(createWhatsNew({ seenKey: KEYS.whatsNewSeen, version: '0.1.5', notes: btoa('feat: more') }).hasUnseen()).toBe(true);
  });
});
