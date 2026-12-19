/**
 * @file chapter-label.ts
 * @description How a chapter name is shown: a name set entirely in capitals ("CHAPTER X.", as some Gutenberg books have it) reads in sentence case ("Chapter X.") with Roman numerals kept, so a list of highlights does not mix "Chapter I." and "CHAPTER X.". The stored text is never changed; only what is drawn.
 * Pure. Used by: CommonplaceView, BookSidePanel.
 */
const ROMAN = /^[IVXLCDM]+[.,:;]?$/;

export function displayChapter(label: string): string {
  const text = label.trim();
  if (!text || /[a-z]/.test(text) || !/[A-Z]/.test(text)) return text;
  let first = true;
  return text
    .split(/(\s+)/)
    .map((word) => {
      if (/^\s*$/.test(word)) return word;
      const lower = word.toLowerCase();
      const out = ROMAN.test(word) && !first ? word : first ? lower.charAt(0).toUpperCase() + lower.slice(1) : lower;
      first = false;
      return out;
    })
    .join('');
}
