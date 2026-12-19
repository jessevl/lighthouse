/**
 * @file epub-figures.test.ts
 * @description The caption-only figure rule: hidden without a picture, kept with one, kept when it is long text.
 */
import { describe, expect, it } from 'vitest';
import { hidePicturelessFigures, isPicturelessFigure } from './epub-figures';

const docOf = (html: string) => new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');

describe('hidePicturelessFigures', () => {
  it('hides a figcenter that holds only a caption (the Gutenberg plate without its picture)', () => {
    const d = docOf('<p>Text</p><div class="figcenter"><span id="img_i_060.jpg"></span><div class="caption"><p>“The entreaties of several”</p></div></div>');
    expect(hidePicturelessFigures(d)).toBe(1);
    expect((d.querySelector('.figcenter') as HTMLElement).style.display).toBe('none');
    expect((d.querySelector('p') as HTMLElement).style.display).toBe('');
  });

  it('keeps a figure with an img, an svg or an image element', () => {
    const d = docOf('<figure><img src="a.png"><figcaption>One</figcaption></figure><div class="figleft"><svg><image href="b.png"/></svg></div>');
    expect(hidePicturelessFigures(d)).toBe(0);
  });

  it('keeps a figure-classed block with real running text', () => {
    const el = docOf(`<div class="figure">${'word '.repeat(80)}</div>`).querySelector('.figure') as Element;
    expect(isPicturelessFigure(el)).toBe(false);
  });

  it('hides a nested pictureless figure once, through the outer one', () => {
    const d = docOf('<div class="figcenter"><div class="figure">Plate caption</div></div>');
    expect(hidePicturelessFigures(d)).toBe(1);
  });
});
