import { getEpubFontStack, normalizeEpubFontValue } from '@/lib/epub-fonts';

export interface TypographySettings {
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
  maxWidth: number;
  /** 'auto' is the article choice (see resolveColumns); books only use 1 and 2. */
  columnCount: 'auto' | 1 | 2;
  margin: number;
  verticalMargin: number;
  paragraphSpacing: number;
  textAlign: string;
  hyphenation: boolean;
  preset: 'custom' | 'original';
}

export const DEFAULT_TYPOGRAPHY: TypographySettings = {
  fontFamily: 'bookerly',
  fontSize: 100,
  lineHeight: 1.7,
  maxWidth: 768,
  columnCount: 1,
  margin: 40,
  verticalMargin: 20,
  paragraphSpacing: 1,
  textAlign: 'left',
  hyphenation: false,
  preset: 'custom',
};

export const DEFAULT_ARTICLE_TYPOGRAPHY: TypographySettings = {
  fontFamily: 'bookerly',
  fontSize: 100,
  lineHeight: 1.7,
  // The reading column; a stored value stays.
  maxWidth: 640,
  columnCount: 'auto',
  margin: 0,
  verticalMargin: 0,
  paragraphSpacing: 1,
  textAlign: 'left',
  hyphenation: true,
  preset: 'custom',
};

export function normalizeTypographySettings(
  settings?: Partial<TypographySettings>,
): TypographySettings {
  return normalizeTypographySettingsWithDefaults(DEFAULT_TYPOGRAPHY, settings);
}

export function normalizeTypographySettingsWithDefaults(
  defaults: TypographySettings,
  settings?: Partial<TypographySettings>,
): TypographySettings {
  // The flow follows the layout, so a stored readingMode is dropped on load.
  const stored: Partial<TypographySettings> & { readingMode?: unknown } = { ...settings };
  delete stored.readingMode;
  const nextSettings = {
    ...defaults,
    ...stored,
  };

  const columnCount = nextSettings.columnCount === 2 || nextSettings.columnCount === 'auto' ? nextSettings.columnCount : 1;

  return {
    ...nextSettings,
    fontFamily: normalizeEpubFontValue(nextSettings.fontFamily),
    maxWidth: Math.min(1440, Math.max(480, nextSettings.maxWidth)),
    columnCount,
    textAlign: nextSettings.textAlign === 'justify' || nextSettings.textAlign === 'original'
      ? nextSettings.textAlign
      : 'left',
    preset: nextSettings.preset === 'original' ? 'original' : 'custom',
  };
}

export function normalizeArticleTypographySettings(
  settings?: Partial<TypographySettings>,
): TypographySettings {
  return {
    ...normalizeTypographySettingsWithDefaults(DEFAULT_ARTICLE_TYPOGRAPHY, settings),
    // The flow comes from the layout now (lib/reader-mode); the field stays because the type is shared with books.
      margin: 0,
    verticalMargin: 0,
  };
}

/** The narrowest column Auto will make: two of these and the gap need the room. */
export const AUTO_COL_MIN = 440;
/** The narrowest column Two will make. */
export const TWO_COL_MIN = 320;
export const COLUMN_GAP = 40;

/** How many columns the room holds for the reader's choice. The room is the reader's width less its gutters, never the page it sizes. */
export function resolveColumns(choice: 'auto' | 1 | 2, roomPx: number, gap = COLUMN_GAP): 1 | 2 {
  if (choice === 1) return 1;
  const min = choice === 2 ? TWO_COL_MIN : AUTO_COL_MIN;
  return roomPx >= min * 2 + gap ? 2 : 1;
}

/** The width of the page for a column count: the room, capped by one reading column or two plus the gap. */
export function pageWidthFor(cols: 1 | 2, roomPx: number, maxWidth: number, gap = COLUMN_GAP): number {
  return Math.max(0, Math.min(roomPx, cols === 2 ? maxWidth * 2 + gap : maxWidth));
}

export function isOriginalTypography(settings: TypographySettings): boolean {
  return settings.preset === 'original';
}

export function getTypographyFontFamily(fontFamily: string): string | undefined {
  const normalizedFont = normalizeEpubFontValue(fontFamily);
  return normalizedFont === 'original' ? undefined : getEpubFontStack(normalizedFont);
}