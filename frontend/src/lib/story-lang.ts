/**
 * @file story-lang.ts
 * @description A story's language for the AI features: Compass's reading when the story has a summary, else the
 * stopword guess of lib/lang on the first characters of its text. Listen (offered for a language the computer voice speaks) and
 * Translate (offered for a language the person does not read) ask it.
 * Used by: components/entries/ArticleReader, ArticleContent, StoryAi.
 */
import type { Entry } from '@/types/api';
import { detectLanguage } from './lang';

/** The language of a story, or null when it cannot be told. */
export function storyLang(entry: Pick<Entry, 'ai' | 'title' | 'content'>, html?: string): string | null {
  if (entry.ai?.lang) return entry.ai.lang;
  const text = `${entry.title}. ${(html ?? entry.content ?? '').slice(0, 6000).replace(/<[^>]+>/g, ' ')}`;
  return detectLanguage(text);
}

/** Whether a story wants translating for someone who reads `langs` (the first is where translations go). */
export function wantsTranslation(lang: string | null, langs: readonly string[]): boolean {
  return !!lang && langs.length > 0 && !langs.includes(lang);
}

/** The names of the languages Lighthouse can tell apart, for Settings and the translation's sheet. */
export const LANGUAGE_NAMES: Record<string, string> = {
  en: 'English',
  nl: 'Dutch',
  de: 'German',
  fr: 'French',
  es: 'Spanish',
  it: 'Italian',
};
