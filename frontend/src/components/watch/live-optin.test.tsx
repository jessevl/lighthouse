import { describe, expect, it } from 'vitest';
import { migrateSettings, useSettingsStore } from '@/stores/settings';
import { watchTabs } from './WatchView';

describe('Live broadcasts is opt-in', () => {
  it('is off by default, and stays off for a save without it', () => {
    expect(useSettingsStore.getState().liveBroadcasts).toBe(false);
    expect(migrateSettings({ calmTitles: true }, 18).liveBroadcasts).toBe(false);
    expect(migrateSettings({ liveBroadcasts: 'yes' }, 18).liveBroadcasts).toBe(false);
    expect(migrateSettings({ liveBroadcasts: true }, 18).liveBroadcasts).toBe(true);
  });

  it('has a phone tab only once switched on', () => {
    expect(watchTabs(false).map((t) => t.value)).toEqual(['new', 'later', 'channels']);
    expect(watchTabs(true).map((t) => t.value)).toEqual(['new', 'later', 'channels', 'tv']);
  });
});
