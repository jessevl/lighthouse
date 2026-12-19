/**
 * @file lookup.ts
 * @description The pure part of Look up: the address of a word's Wiktionary page, offered when there is no entry.
 * Used by: LookupCard.
 */

/** The address of a word's page, for the link when there is no entry. */
export function wiktionaryUrl(word: string): string {
  return `https://en.wiktionary.org/wiki/${encodeURIComponent(word.replace(/ /g, '_'))}`;
}
