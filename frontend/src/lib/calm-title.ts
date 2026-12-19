/**
 * @file calm-title.ts
 * @description Calm titles: a video title with the shouting taken out. Pure and deterministic; the original is always one hover away.
 * Rules, in order: strip emoji; collapse runs of `!` and `?` (and `?!`) to one mark and runs of `…` or `...` to one `…`; strip a trailing `!`; then, when more than half of the letters are capitals, sentence-case the whole title (acronyms on the short allow-list stay capitals); otherwise lower only the words in ALL CAPS of more than four letters. Short caps words (four letters or fewer) are left alone in that case.
 * Used by: components/watch (tiles, video page, queue rows).
 */

/** Acronyms that keep their capitals when a whole title is sentence-cased. */
export const CALM_ACRONYMS: ReadonlySet<string> = new Set(['USA', 'NASA', 'DIY', 'AI', 'TV', 'PC', 'UK', 'EU', 'NYC', 'LED', 'CPU', 'GPU']);

/** A word of capitals longer than this is lowered; shorter ones are read as acronyms. */
const LONGEST_ACRONYM = 4;

const EMOJI = /\p{Extended_Pictographic}|\p{Emoji_Modifier}|[\u{1F1E6}-\u{1F1FF}]|\u{FE0F}|\u{200D}|\u{20E3}/gu;
const WORD = /\p{L}[\p{L}'’]*/gu;

const letters = (word: string): string => word.replace(/['’]/g, '');
const isAllCaps = (word: string): boolean => {
  const l = letters(word);
  return l.length > 0 && l === l.toUpperCase() && l !== l.toLowerCase();
};

/** Share of the letters that are capitals, 0 when there are no letters. */
export function capitalShare(text: string): number {
  const all = text.match(/\p{L}/gu) ?? [];
  if (all.length === 0) return 0;
  const caps = text.match(/\p{Lu}/gu) ?? [];
  return caps.length / all.length;
}

function stripEmoji(text: string): string {
  return text.replace(EMOJI, '');
}

function collapsePunctuation(text: string): string {
  return text
    .replace(/[!?]{2,}/g, (run) => (run.includes('?') ? '?' : '!'))
    .replace(/(?:…|\.{3,})+/g, '…')
    .replace(/!+(?=\s*$)/, '');
}

function tidy(text: string): string {
  return text.replace(/\s+/g, ' ').replace(/\s+([?!,.…])/g, '$1').trim();
}

/** Lower-case everything, then give back capitals to the allow-listed acronyms, a lone "I", and the start of each sentence. */
function sentenceCase(text: string): string {
  const lowered = text.replace(WORD, (word) => {
    const upper = word.toUpperCase();
    if (word === upper && CALM_ACRONYMS.has(upper)) return upper; // only keep what was already capitals
    if (upper === 'I') return 'I';
    if (/^I['’](M|LL|VE|D)$/.test(upper)) return `I${word.slice(1).toLowerCase()}`;
    return word.toLowerCase();
  });
  let atStart = true;
  let out = '';
  for (const ch of lowered) {
    if (atStart && /\p{L}/u.test(ch)) {
      out += ch.toUpperCase();
      atStart = false;
      continue;
    }
    out += ch;
    if (/[.?!…]/.test(ch)) atStart = true;
    else if (/\p{L}|\p{N}/u.test(ch)) atStart = false;
  }
  return out;
}

/** Lower only the long ALL CAPS words; the first word of the title keeps a capital. */
function lowerShouting(text: string): string {
  let first = true;
  return text.replace(WORD, (word) => {
    const atStart = first;
    first = false;
    if (!isAllCaps(word) || letters(word).length <= LONGEST_ACRONYM || CALM_ACRONYMS.has(word)) return word;
    const lower = word.toLowerCase();
    return atStart ? lower.charAt(0).toUpperCase() + lower.slice(1) : lower;
  });
}

/** The calm version of a title. Returns the original (trimmed) when nothing is left. */
export function calmTitle(title: string): string {
  const original = title.trim();
  if (!original) return original;
  const cleaned = tidy(collapsePunctuation(stripEmoji(original)));
  if (!cleaned) return original;
  return capitalShare(cleaned) > 0.5 ? sentenceCase(cleaned) : lowerShouting(cleaned);
}

/** Whether calming changed the title enough to say so ("calmed"). */
export function wasCalmed(title: string): boolean {
  return calmTitle(title) !== title.trim();
}
