import { describe, expect, it } from 'vitest';
import { EPUB_FONT_FACE_CSS, EPUB_FONT_FAMILY } from './epub-fonts';

describe('EPUB_FONT_FACE_CSS', () => {
  const rules = EPUB_FONT_FACE_CSS.split('@font-face').slice(1);
  it('declares every reading face from its basic Latin file as well as Latin Extended', () => {
    for (const family of Object.values(EPUB_FONT_FAMILY)) {
      const own = rules.filter((r) => r.includes(`'${family}'`));
      for (const style of ['normal', 'italic']) {
        const ofStyle = own.filter((r) => r.includes(`font-style: ${style}`));
        expect(ofStyle.some((r) => /-latin-(wght|400)-/.test(r) && r.includes('unicode-range: U+0000-00FF')), `${family} ${style} basic Latin`).toBe(true);
        expect(ofStyle.some((r) => r.includes('-latin-ext-') && r.includes('unicode-range: U+0100-02BA')), `${family} ${style} Latin Extended`).toBe(true);
      }
    }
  });
});
