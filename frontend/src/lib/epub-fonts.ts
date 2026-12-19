import literataNormal from '@fontsource-variable/literata/files/literata-latin-wght-normal.woff2';
import literataItalic from '@fontsource-variable/literata/files/literata-latin-wght-italic.woff2';
import literataNormalExt from '@fontsource-variable/literata/files/literata-latin-ext-wght-normal.woff2';
import literataItalicExt from '@fontsource-variable/literata/files/literata-latin-ext-wght-italic.woff2';
import ebGaramondNormal from '@fontsource/eb-garamond/files/eb-garamond-latin-400-normal.woff2';
import ebGaramondItalic from '@fontsource/eb-garamond/files/eb-garamond-latin-400-italic.woff2';
import ebGaramondNormalExt from '@fontsource/eb-garamond/files/eb-garamond-latin-ext-400-normal.woff2';
import ebGaramondItalicExt from '@fontsource/eb-garamond/files/eb-garamond-latin-ext-400-italic.woff2';
import robotoNormal from '@fontsource/roboto/files/roboto-latin-400-normal.woff2';
import robotoItalic from '@fontsource/roboto/files/roboto-latin-400-italic.woff2';
import robotoNormalExt from '@fontsource/roboto/files/roboto-latin-ext-400-normal.woff2';
import robotoItalicExt from '@fontsource/roboto/files/roboto-latin-ext-400-italic.woff2';
import openSansNormal from '@fontsource/open-sans/files/open-sans-latin-400-normal.woff2';
import openSansItalic from '@fontsource/open-sans/files/open-sans-latin-400-italic.woff2';
import openSansNormalExt from '@fontsource/open-sans/files/open-sans-latin-ext-400-normal.woff2';
import openSansItalicExt from '@fontsource/open-sans/files/open-sans-latin-ext-400-italic.woff2';

export const EPUB_FONT_FAMILY = {
  bookerlyFallback: 'Lighthouse Bookerly Fallback',
  literata: 'Lighthouse Literata',
  ebGaramond: 'Lighthouse EB Garamond',
  roboto: 'Lighthouse Roboto',
  openSans: 'Lighthouse Open Sans',
} as const;

export function normalizeEpubFontValue(fontValue: string): string {
  switch (fontValue) {
    case 'original':
    case 'bookerly':
    case 'literata':
    case 'georgia':
    case 'verdana':
    case 'eb-garamond':
    case 'roboto':
    case 'open-sans':
    case 'geist':
      return fontValue;
    case 'system':
      return 'bookerly';
    case 'source-serif-4':
      return 'eb-garamond';
    case 'atkinson-hyperlegible':
      return 'open-sans';
    default:
      return 'bookerly';
  }
}

export function getEpubFontStack(fontValue: string): string {
  switch (fontValue) {
    case 'system':
      return '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    case 'bookerly':
      return `"Bookerly", "${EPUB_FONT_FAMILY.bookerlyFallback}", "${EPUB_FONT_FAMILY.literata}", Georgia, serif`;
    case 'literata':
      return `"${EPUB_FONT_FAMILY.literata}", Georgia, serif`;
    case 'georgia':
      return 'Georgia, serif';
    case 'verdana':
      return 'Verdana, Geneva, sans-serif';
    case 'eb-garamond':
      return `"${EPUB_FONT_FAMILY.ebGaramond}", Georgia, serif`;
    case 'roboto':
      return `"${EPUB_FONT_FAMILY.roboto}", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
    case 'geist':
      // The interface face, loaded globally (styles/fonts.css); only the article reader offers it.
      return '"Geist Variable", Geist, system-ui, sans-serif';
    case 'open-sans':
      return `"${EPUB_FONT_FAMILY.openSans}", "Helvetica Neue", Arial, sans-serif`;
    default:
      return fontValue;
  }
}

/** Fontsource's subset ranges, as in styles/fonts.css: basic Latin and Latin Extended are separate files. */
const LATIN_RANGE = 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';
const LATIN_EXT_RANGE = 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF';

interface FaceFiles {
  family: string;
  weight: string;
  normal: { latin: string; ext: string };
  italic: { latin: string; ext: string };
}

/**
 * Every reading face is declared from both of its subset files, each with its range. The Latin Extended file alone
 * holds "A" and the accented letters but not the rest of the alphabet, so a face declared from it alone drew every
 * other letter in the next font of the stack (Georgia), with a stray Literata "A" in the middle of a word.
 */
const FACES: FaceFiles[] = [
  { family: EPUB_FONT_FAMILY.bookerlyFallback, weight: '200 900', normal: { latin: literataNormal, ext: literataNormalExt }, italic: { latin: literataItalic, ext: literataItalicExt } },
  { family: EPUB_FONT_FAMILY.literata, weight: '200 900', normal: { latin: literataNormal, ext: literataNormalExt }, italic: { latin: literataItalic, ext: literataItalicExt } },
  { family: EPUB_FONT_FAMILY.ebGaramond, weight: '400', normal: { latin: ebGaramondNormal, ext: ebGaramondNormalExt }, italic: { latin: ebGaramondItalic, ext: ebGaramondItalicExt } },
  { family: EPUB_FONT_FAMILY.roboto, weight: '400', normal: { latin: robotoNormal, ext: robotoNormalExt }, italic: { latin: robotoItalic, ext: robotoItalicExt } },
  { family: EPUB_FONT_FAMILY.openSans, weight: '400', normal: { latin: openSansNormal, ext: openSansNormalExt }, italic: { latin: openSansItalic, ext: openSansItalicExt } },
];

const faceRule = (family: string, style: string, weight: string, url: string, range: string) => `
@font-face {
  font-family: '${family}';
  src: url('${url}') format('woff2');
  font-style: ${style};
  font-weight: ${weight};
  font-display: swap;
  unicode-range: ${range};
}`;

export const EPUB_FONT_FACE_CSS = FACES.map((f) =>
  (['normal', 'italic'] as const)
    .map((style) => faceRule(f.family, style, f.weight, f[style].latin, LATIN_RANGE) + faceRule(f.family, style, f.weight, f[style].ext, LATIN_EXT_RANGE))
    .join(''),
).join('\n');