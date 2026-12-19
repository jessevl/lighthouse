/**
 * @file lang.ts
 * @description Guess the language of a story from its first 2,000 characters by counting stopwords. The article body
 * gets the result as `lang`, so `hyphens: auto` hyphenates by the right dictionary. Null when the text is too short or too mixed to say.
 * Used by: lib/article-typesetting.
 */

export type Lang = 'en' | 'nl' | 'de' | 'fr' | 'es' | 'it';

const WORDS: Record<Lang, string> = {
  en: 'the and of to is that with for was are this have from not but they which you their has were will would been about',
  nl: 'de het een en van dat niet met voor ook zijn maar wordt naar bij aan deze heeft door als nog worden werd haar zij',
  de: 'der die das und ist nicht mit ein eine auf den für von dem sich auch wird zu sind aber noch wie nach wurde hat',
  fr: 'le les des est une pour dans que qui pas sur au avec ont cette sont mais plus par être aux ses leur',
  es: 'el los las una por con para que del es se más pero como su sus está fue han muy también sobre',
  it: 'il gli che di della per con una sono non più nel anche come ma delle degli alla questo stato hanno',
};

const STOPWORDS = Object.fromEntries(
  (Object.keys(WORDS) as Lang[]).map((lang) => [lang, new Set(WORDS[lang].split(' '))]),
) as Record<Lang, Set<string>>;

const SAMPLE_CHARS = 2000;
/** Stopword hits the winner needs, and how far it must lead the runner-up. */
const MIN_HITS = 6;
const MIN_LEAD = 1.3;

export function detectLanguage(text: string): Lang | null {
  const words = text.slice(0, SAMPLE_CHARS).toLowerCase().match(/[\p{L}']+/gu);
  if (!words) return null;
  const langs = Object.keys(STOPWORDS) as Lang[];
  const hits = Object.fromEntries(langs.map((l) => [l, 0])) as Record<Lang, number>;
  for (const word of words) {
    for (const lang of langs) if (STOPWORDS[lang].has(word)) hits[lang] += 1;
  }
  const ranked = langs.slice().sort((a, b) => hits[b] - hits[a]);
  const best = hits[ranked[0]];
  if (best < MIN_HITS || best < hits[ranked[1]] * MIN_LEAD) return null;
  return ranked[0];
}
