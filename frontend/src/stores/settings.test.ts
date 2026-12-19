import { describe, expect, it } from 'vitest';
import { MAX_AUTO_DOWNLOADS, migrateSettings, useSettingsStore } from './settings';

describe('migrateSettings', () => {
  it('drops themeVariant and accentColor from a v9 blob and keeps other fields', () => {
    const out = migrateSettings(
      {
        theme: 'dark',
        themeVariant: 'cool',
        accentColor: 'blue',
        einkMode: false,
        viewMode: 'cards',
        showReadingTime: false,
      },
      9,
    );
    expect(out).not.toHaveProperty('themeVariant');
    expect(out).not.toHaveProperty('accentColor');
    expect(out.theme).toBe('dark');
    expect(out.showReadingTime).toBe(false);
  });

  it('maps a v1 themeVariant "eink" to einkMode and strips the variant', () => {
    const out = migrateSettings({ theme: 'light', themeVariant: 'eink' }, 1);
    expect(out.einkMode).toBe(true);
    expect(out).not.toHaveProperty('themeVariant');
    expect(out.theme).toBe('light');
  });

  it('passes through empty state', () => {
    expect(migrateSettings(undefined, 9)).toBeUndefined();
  });
});

describe('migrateSettings v11', () => {
  it('strips confirmMarkAllRead', () => {
    const out = migrateSettings({ theme: 'dark', confirmMarkAllRead: true, showReadingTime: false }, 10);
    expect(out).not.toHaveProperty('confirmMarkAllRead');
    expect(out.theme).toBe('dark');
    expect(out.showReadingTime).toBe(false);
  });

  it('drops the materialised Home view mode but keeps real choices', () => {
    const out = migrateSettings({ viewModesByScope: { home: 'list', 'feed:3': 'cards' } }, 10);
    expect(out.viewsByScope).not.toHaveProperty('home');
    expect(out.viewsByScope['feed:3']).toEqual({ layout: 'cards', open: 'beside' });
  });
});

describe('migrateSettings v12', () => {
  it('drops the per-list excerpt line counts and keeps the rest', () => {
    const out = migrateSettings({ density: 'compact', magazineExcerptLines: 7, cardsExcerptLines: 4 }, 11);
    expect(out).not.toHaveProperty('magazineExcerptLines');
    expect(out).not.toHaveProperty('cardsExcerptLines');
    expect(out.density).toBe('compact');
  });
});

describe('migrateSettings v13', () => {
  const v12 = {
    density: 'compact',
    articleTypography: { fontSize: 110, columnCount: 2, readingMode: 'paginated' },
  };

  it('resets every stored article column choice to auto and keeps the rest', () => {
    for (const columnCount of [1, 2]) {
      const out = migrateSettings({ ...v12, articleTypography: { ...v12.articleTypography, columnCount } }, 12);
      expect(out.articleTypography.columnCount).toBe('auto');
      expect(out.articleTypography.fontSize).toBe(110);
    }
    expect(migrateSettings(v12, 12).density).toBe('compact');
  });

  it('keeps a stored density', () => {
    expect(migrateSettings({ ...v12, density: 'roomy' }, 13)).toMatchObject({ density: 'roomy' });
  });

  it('does not reset a v13 column choice', () => {
    const out = migrateSettings({ articleTypography: { columnCount: 2 } }, 13);
    expect(out.articleTypography.columnCount).toBe(2);
  });
});

describe('migrateSettings v14', () => {
  const v13 = {
    viewMode: 'magazine',
    viewModesByScope: { home: 'magazine', 'feed:3': 'cards', 'category:2': 'list', starred: 'list', audio: 'list', video: 'cards' },
    defaultViewMode: 'cards',
    frontPageMarkRead: 'always',
    density: 'compact',
  };

  it('turns each scope into Layout x Open stories, with Magazine as Cards + Full screen', () => {
    const out = migrateSettings(v13, 13);
    expect(out.viewsByScope.home).toEqual({ layout: 'cards', open: 'full' });
    expect(out.viewsByScope['feed:3']).toEqual({ layout: 'cards', open: 'beside' });
    expect(out.viewsByScope['category:2']).toEqual({ layout: 'list', open: 'beside' });
    expect(out.viewsByScope).not.toHaveProperty('starred');
  });

  it('deletes the old keys so persist cannot merge them back', () => {
    const out = migrateSettings(v13, 13);
    expect(out).not.toHaveProperty('viewModesByScope');
    expect(out).not.toHaveProperty('frontPageMarkRead');
    expect(out).not.toHaveProperty('viewMode');
    expect(out.density).toBe('compact');
  });

  it('maps a Magazine default to Cards + Full screen and keeps other defaults', () => {
    expect(migrateSettings({ defaultViewMode: 'magazine' }, 13)).toMatchObject({ defaultViewMode: 'cards', defaultOpenMode: 'full' });
    expect(migrateSettings({ defaultViewMode: 'cards' }, 13)).toMatchObject({ defaultViewMode: 'cards', defaultOpenMode: 'beside' });
  });

  it('defaults Remove once read to off and keeps a v14 blob as it is', () => {
    expect(migrateSettings({}, 13).readLaterRemoveOnRead).toBe(false);
    const v14 = { viewsByScope: { home: { layout: 'cards', open: 'full' } }, defaultOpenMode: 'full', readLaterRemoveOnRead: true };
    expect(migrateSettings(v14, 14)).toMatchObject(v14);
  });
});

describe('migrateSettings v17', () => {
  const v16 = {
    hideAdsInMagazines: true,
    adDetectionThreshold: 70,
    recentOfflineMagazinesLimit: 5,
    audioCategoryId: 4,
    videoCategoryId: 5,
    magazinesCategoryId: 6,
    recentOfflineBooksLimit: 2,
    lightsOutTime: '22:30',
  };

  it('drops the keys version 17 retires, and keeps the rest', () => {
    const out = migrateSettings(v16, 16);
    for (const key of ['hideAdsInMagazines', 'adDetectionThreshold', 'recentOfflineMagazinesLimit', 'audioCategoryId', 'videoCategoryId', 'magazinesCategoryId']) {
      expect(out).not.toHaveProperty(key);
    }
    expect(out).toMatchObject({ recentOfflineBooksLimit: 2, lightsOutTime: '22:30' });
  });

  it('drops them from older blobs too', () => {
    expect(migrateSettings({ magazinesCategoryId: 6 }, 9)).not.toHaveProperty('magazinesCategoryId');
  });
});

describe('migrateSettings v18', () => {
  it('gives an older blob the Listen and Watch defaults', () => {
    expect(migrateSettings({ lightsOutTime: '22:30' }, 17)).toMatchObject({
      autoDownloadCount: 3,
      downloadsWifiOnly: true,
      defaultArrival: 'new',
      calmTitles: true,
      sponsorCategories: ['sponsor', 'selfpromo', 'interaction'],
      lightsOutTime: '22:30',
    });
  });

  it('keeps valid choices and repairs invalid ones', () => {
    const kept = migrateSettings({ autoDownloadCount: 0, downloadsWifiOnly: false, defaultArrival: 'library', calmTitles: false, sponsorCategories: ['sponsor'] }, 17);
    expect(kept).toMatchObject({ autoDownloadCount: 0, downloadsWifiOnly: false, defaultArrival: 'library', calmTitles: false, sponsorCategories: ['sponsor'] });
    const repaired = migrateSettings({ autoDownloadCount: 'many', defaultArrival: 'soon', sponsorCategories: 'all' }, 17);
    expect(repaired).toMatchObject({ autoDownloadCount: 3, defaultArrival: 'new', sponsorCategories: ['sponsor', 'selfpromo', 'interaction'] });
  });

  it('keeps the download count inside the range the Settings control offers', () => {
    expect(migrateSettings({ autoDownloadCount: 20 }, 17).autoDownloadCount).toBe(MAX_AUTO_DOWNLOADS);
    expect(migrateSettings({ autoDownloadCount: -2 }, 17).autoDownloadCount).toBe(0);
  });

  it('opens new views as Cards from v19, and drops a stored Plain list', () => {
    expect(migrateSettings({ defaultViewMode: 'list' }, 18)).toMatchObject({ defaultViewMode: 'cards' });
    expect(migrateSettings({ defaultViewMode: 'list' }, 19)).toMatchObject({ defaultViewMode: 'list' });
    const out = migrateSettings({ viewsByScope: { home: { layout: 'list', open: 'beside', arrange: 'plain' } } }, 18);
    expect(out.viewsByScope.home).toEqual({ layout: 'list', open: 'beside' });
  });
});

describe('migrateSettings v21', () => {
  it("drops the settings version 21 retires, and keeps the e-ink choice", () => {
    const out = migrateSettings({ einkMode: true, einkPowerSavingEnabled: true, einkDebugPanelEnabled: true, readerToolbarHideDelay: 2 }, 20);
    expect(out).not.toHaveProperty('einkPowerSavingEnabled');
    expect(out).not.toHaveProperty('einkDebugPanelEnabled');
    expect(out).toMatchObject({ einkMode: true, readerToolbarHideDelay: 2 });
  });
});

describe('applyViewToAll', () => {
  it('copies the view on screen into the defaults and every existing view', () => {
    useSettingsStore.setState({
      defaultViewMode: 'cards',
      defaultOpenMode: 'beside',
      viewsByScope: { home: { layout: 'list', open: 'full' }, 'folder:1': { layout: 'cards', open: 'beside' } },
    });
    useSettingsStore.getState().applyViewToAll('home');
    const s = useSettingsStore.getState();
    expect(s.viewsByScope).toEqual({ home: { layout: 'list', open: 'full' }, 'folder:1': { layout: 'list', open: 'full' } });
    expect(s).toMatchObject({ defaultViewMode: 'list', defaultOpenMode: 'full' });
  });
});
