/**
 * @file podcast-browse.ts
 * @description The choices of Browse in the Add sheet: Apple's podcast categories (genre ids) and the countries whose charts are offered, plus the country a browser's language points to. Pure.
 * Used by: components/feeds/SubscribeDialog.
 */

export const BROWSE_CATEGORIES: ReadonlyArray<{ id: string; label: string }> = [
  { id: '', label: 'All' },
  { id: '1303', label: 'Comedy' },
  { id: '1489', label: 'News' },
  { id: '1488', label: 'True crime' },
  { id: '1318', label: 'Technology' },
  { id: '1545', label: 'Sports' },
  { id: '1533', label: 'Science' },
  { id: '1324', label: 'Society and culture' },
  { id: '1321', label: 'Business' },
  { id: '1487', label: 'History' },
  { id: '1304', label: 'Education' },
  { id: '1512', label: 'Health and fitness' },
  { id: '1305', label: 'Kids and family' },
  { id: '1310', label: 'Music' },
  { id: '1309', label: 'TV and film' },
  { id: '1301', label: 'Arts' },
  { id: '1483', label: 'Fiction' },
  { id: '1314', label: 'Religion and spirituality' },
];

export const BROWSE_COUNTRIES: ReadonlyArray<{ code: string; label: string }> = [
  { code: 'us', label: 'United States' },
  { code: 'gb', label: 'United Kingdom' },
  { code: 'ca', label: 'Canada' },
  { code: 'au', label: 'Australia' },
  { code: 'ie', label: 'Ireland' },
  { code: 'nl', label: 'Netherlands' },
  { code: 'be', label: 'Belgium' },
  { code: 'de', label: 'Germany' },
  { code: 'fr', label: 'France' },
  { code: 'es', label: 'Spain' },
  { code: 'it', label: 'Italy' },
  { code: 'se', label: 'Sweden' },
  { code: 'br', label: 'Brazil' },
  { code: 'mx', label: 'Mexico' },
  { code: 'in', label: 'India' },
  { code: 'jp', label: 'Japan' },
];

/** The charts' country for a browser language ("nl-NL" gives nl); United States when it is not one we list. */
export function countryFromLanguage(language: string | undefined): string {
  const region = /[-_]([A-Za-z]{2})\b/.exec(language ?? '')?.[1]?.toLowerCase();
  if (region && BROWSE_COUNTRIES.some((c) => c.code === region)) return region;
  const lang = (language ?? '').slice(0, 2).toLowerCase();
  return BROWSE_COUNTRIES.find((c) => c.code === lang)?.code ?? 'us';
}
