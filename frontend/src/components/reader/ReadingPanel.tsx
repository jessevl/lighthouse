/**
 * @file ReadingPanel.tsx
 * @description The article binding of the Reading settings card: reads and writes the settings store and the reader's resolved flow, and hands them to ReadingCard. There is no Scroll/Pages choice; the layout sets the flow (lib/reader-mode), and Columns shows only when the story is in pages.
 * Used by: ArticleReader (pushes it into the side panel slot), StoryBar (the card of the full view).
 */
/* eslint-disable react-refresh/only-export-components -- the panel exports its opener beside the component; hot reload falls back to a full reload */
import { useResolvedIsDark } from '@/hooks/useResolvedIsDark';
import type { EpubReaderTheme } from '@/lib/epub-reader-themes';
import { pageChoices, pageChoicesNote } from '@/lib/reader-panel';
import { resolveReaderTheme } from '@/lib/reader-surface';
import { applyChoice, themeChoice, type ThemeChoice } from '@/lib/theme';
import { DEFAULT_ARTICLE_TYPOGRAPHY } from '@/lib/typography';
import { useSettingsStore } from '@/stores/settings';
import { useReaderFlowStore } from '@/stores/readerFlow';
import { ReadingCard } from './ReadingCard';

/** The `id` the panel registers with the shell's side panel slot. */
export const READING_PANEL_ID = 'reading';

interface ReadingPanelProps {
  onClose: () => void;
}

export function ReadingPanel({ onClose }: ReadingPanelProps) {
  const typography = useSettingsStore((s) => s.articleTypography);
  const setTypography = useSettingsStore((s) => s.setArticleTypography);
  const theme = useSettingsStore((s) => s.theme);
  const einkMode = useSettingsStore((s) => s.einkMode);
  const lightTheme = useSettingsStore((s) => s.articleLightTheme);
  const darkTheme = useSettingsStore((s) => s.articleDarkTheme);
  const setLightTheme = useSettingsStore((s) => s.setArticleLightTheme);
  const setDarkTheme = useSettingsStore((s) => s.setArticleDarkTheme);
  const appIsDark = useResolvedIsDark();
  const paginated = useReaderFlowStore((s) => s.paginated);
  const resolvedColumns = useReaderFlowStore((s) => s.resolvedColumns);
  const canUseTwoColumns = useReaderFlowStore((s) => s.canUseTwoColumns);

  const pageTheme = resolveReaderTheme({ einkMode, appIsDark, lightTheme, darkTheme });
  const setPage = (next: EpubReaderTheme) => (appIsDark ? setDarkTheme(next) : setLightTheme(next));

  const reset = () => {
    setTypography(DEFAULT_ARTICLE_TYPOGRAPHY);
    setLightTheme('light');
    setDarkTheme('dark');
  };

  // Light and Dark turn follow-system off, like Settings; E-ink leaves the theme alone.
  const chooseTheme = (choice: ThemeChoice) => useSettingsStore.setState(applyChoice(choice));

  return (
    <ReadingCard
      variant="article"
      flow={paginated ? 'pages' : 'scroll'}
      typography={typography}
      onChange={(patch) => setTypography({ ...typography, ...patch })}
      page={{ value: pageTheme, choices: pageChoices({ appIsDark, einkMode }), note: pageChoicesNote({ appIsDark, einkMode }), onChange: setPage }}
      columns={{
        resolved: resolvedColumns,
        allowAuto: true,
        maxAvailable: canUseTwoColumns ? 2 : 1,
        hint: canUseTwoColumns ? undefined : 'Two columns need a wider window',
      }}
      theme={{ choice: themeChoice({ theme, einkMode }, appIsDark), onChoose: chooseTheme }}
      onReset={reset}
      onClose={onClose}
    />
  );
}
