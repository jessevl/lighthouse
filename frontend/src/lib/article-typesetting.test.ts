import { describe, expect, it } from 'vitest';
import { choosePullQuote, findFootnotes, pickDropCapParagraph, typesetArticle } from './article-typesetting';

const long = (n: number) =>
  `Lighthouse keeps the line between what is new and what is worth reading, and it does so without hurry ${'on a quiet evening '.repeat(n)}and nothing more.`;
const doc = (html: string) => new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html').body;

describe('drop cap', () => {
  it('goes on a long first paragraph that starts with a letter', () => {
    expect(pickDropCapParagraph(doc(`<p>${long(4)}</p><p>Two</p>`))).not.toBeNull();
  });
  it('skips short paragraphs and ones that start with a quote or digit', () => {
    expect(pickDropCapParagraph(doc('<p>Short.</p>'))).toBeNull();
    expect(pickDropCapParagraph(doc(`<p>“${long(4)}</p>`))).toBeNull();
    expect(pickDropCapParagraph(doc(`<p>1984 ${long(4)}</p>`))).toBeNull();
  });
});

describe('choosePullQuote', () => {
  const filler = 'Filler words that run on for a while without any end in sight, until they stop.';
  const paragraphs = [
    filler,
    filler,
    'Nobody expected it. "The best readers are the ones who stop when they are done," she said to the room that day.',
    'A plain sentence that is long enough to be a candidate for the quote but has no marks in it at all, really, and then some more words follow it.',
    filler,
    filler,
  ];
  it('prefers the sentence near 120 characters with quotation marks, from the middle of the story', () => {
    const pick = choosePullQuote(paragraphs);
    expect(pick?.sentence).toContain('The best readers');
    expect(pick?.index).toBe(2);
    expect(choosePullQuote(paragraphs)).toEqual(pick);
  });
  it('finds nothing when no sentence fits', () => {
    expect(choosePullQuote(['Short.', 'Also short.'])).toBeNull();
  });
});

describe('typesetArticle', () => {
  const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');
  const story = Array.from(
    { length: 10 },
    (_, i) => `<p>${i === 4 ? 'Here is a sentence of about a hundred and twenty characters, written so that it fits the pull quote rule rather well. ' : ''}${words(130)}.</p>`,
  ).join('');

  it('adds a pull quote in two columns only', () => {
    const two = typesetArticle(story, { paged: true, columns: 2, marginNotes: false });
    expect(two.pullQuote).toContain('Here is a sentence');
    expect(two.html).toContain('class="lh-pull"');
    expect(typesetArticle(story, { paged: true, columns: 1, marginNotes: false }).html).not.toContain('lh-pull');
    expect(typesetArticle(story, { paged: false, columns: 2, marginNotes: false }).html).not.toContain('lh-pull');
    expect(typesetArticle(`<p>${words(300)}.</p>`, { paged: true, columns: 2, marginNotes: false }).pullQuote).toBeNull();
  });
});

describe('footnotes', () => {
  const html =
    '<p>First claim.<sup><a href="#fn1" id="r1">1</a></sup> Second claim.<sup><a href="#fn2">2</a></sup></p>' +
    '<p>Padding paragraph one. Padding two. Padding three.</p><p>More padding here.</p>' +
    '<ol class="footnotes"><li id="fn1">The first note. <a href="#r1">↩</a></li><li id="fn2">The second note.</li></ol>';

  it('maps references to their notes and drops the back-link', () => {
    const { notes, refs } = findFootnotes(doc(html));
    expect(notes.map((n) => n.text)).toEqual(['The first note.', 'The second note.']);
    expect(refs.map((r) => r.id)).toEqual(['fn1', 'fn2']);
  });

  it('ignores links to anchors that are not notes at the end', () => {
    expect(findFootnotes(doc('<p><a href="#top">Top</a></p><p id="top">x</p>')).notes).toEqual([]);
  });

  it('marks the references, adds a Notes heading and margin notes when there is room', () => {
    const popover = typesetArticle(html, { paged: false, columns: 1, marginNotes: false });
    expect(popover.html).toContain('data-fn="fn1"');
    expect(popover.html).toContain('>Notes</h2>');
    expect(popover.html).not.toContain('lh-mnote');
    const margin = typesetArticle(html, { paged: false, columns: 1, marginNotes: true });
    expect(margin.html).toContain('lh-mnote');
  });
});
