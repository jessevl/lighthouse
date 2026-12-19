import { afterEach, describe, expect, it, vi } from 'vitest';
import { dropLegacyAudioCache, LEGACY_AUDIO_CACHE } from './ahead';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the unused audio cache', () => {
  it('is deleted', () => {
    const del = vi.fn(() => Promise.resolve(true));
    vi.stubGlobal('caches', { delete: del });
    dropLegacyAudioCache();
    expect(del).toHaveBeenCalledWith(LEGACY_AUDIO_CACHE);
  });

  it('does nothing without Cache Storage', () => {
    vi.stubGlobal('caches', undefined);
    expect(() => dropLegacyAudioCache()).not.toThrow();
  });
});
