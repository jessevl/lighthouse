/**
 * @file AppearanceSection.tsx
 * @description Settings › Appearance, on this device: the theme as Frameer's picture cards (Light, Dark, Match the system, and E-ink, Lighthouse's mode; picking E-ink keeps the light or dark choice for when it is turned off), E-ink's own option while it is on (how long the reader's controls stay), and how lists look (density, pictures and excerpts, minutes to read). Everything applies the moment it changes.
 * Used by: SettingsPage (Appearance).
 */
import { Group, SegmentedRow, SwitchRow, ThemeCards, type ThemeValue } from '@frameer/settings';
import { useSettingsStore, type Density } from '@/stores/settings';
import { applyChoice } from '@/lib/theme';
import { HIDE_CONTROLS_OPTIONS, hideControlsChoice } from '@/lib/reader-controls';
import { segOptions } from './parts';

const DENSITY: ReadonlyArray<{ id: Density; label: string }> = [
  { id: 'compact', label: 'Compact' },
  { id: 'comfortable', label: 'Comfortable' },
  { id: 'roomy', label: 'Roomy' },
];

export default function AppearanceSection() {
  const theme = useSettingsStore((s) => s.theme);
  const einkMode = useSettingsStore((s) => s.einkMode);
  const readerToolbarHideDelay = useSettingsStore((s) => s.readerToolbarHideDelay);
  const setReaderToolbarHideDelay = useSettingsStore((s) => s.setReaderToolbarHideDelay);
  const density = useSettingsStore((s) => s.density);
  const setDensity = useSettingsStore((s) => s.setDensity);
  const showArticleImages = useSettingsStore((s) => s.showArticleImages);
  const showExcerpts = useSettingsStore((s) => s.showExcerpts);
  const setShowArticleImages = useSettingsStore((s) => s.setShowArticleImages);
  const setShowExcerpts = useSettingsStore((s) => s.setShowExcerpts);
  const showReadingTime = useSettingsStore((s) => s.showReadingTime);
  const setShowReadingTime = useSettingsStore((s) => s.setShowReadingTime);

  const pickTheme = (next: ThemeValue) => useSettingsStore.setState(next === 'system' ? { einkMode: false, theme: 'system' } : applyChoice(next));
  // One switch for both: pictures and excerpts appear and disappear together.
  const picturesAndExcerpts = showArticleImages && showExcerpts;
  const setPictures = (on: boolean) => {
    setShowArticleImages(on);
    setShowExcerpts(on);
  };

  return (
    <>
      <ThemeCards value={theme} onChange={pickTheme} eink={{ on: einkMode, onPick: () => useSettingsStore.setState(applyChoice('eink')) }} />

      {einkMode ? (
        <Group title="E-ink" testId="eink-options">
          <SegmentedRow
            line="readerview"
            label="Hide controls after"
            hint="The reader's bars and page buttons"
            options={segOptions(HIDE_CONTROLS_OPTIONS)}
            value={String(hideControlsChoice(readerToolbarHideDelay))}
            onChange={(v) => setReaderToolbarHideDelay(Number(v))}
          />
        </Group>
      ) : null}

      <Group title="Lists">
        <SegmentedRow<Density> line="rows" label="Density" hint="Rows of 60, 80 or 96 px; 2, 3 or 5 lines in cards" options={DENSITY} value={density} onChange={setDensity} />
        <SwitchRow line="photos" label="Pictures and excerpts" hint="One line in lists, more in cards" on={picturesAndExcerpts} onChange={setPictures} />
        <SwitchRow line="timer" label="Minutes to read and listen" on={showReadingTime} onChange={setShowReadingTime} />
      </Group>
    </>
  );
}
