/**
 * @file notes.ts
 * @description Show notes for Now playing: the entry's HTML with scripts, frames and event handlers removed, and every timestamp ("12:40", "1:02:15") turned into a button that seeks. Links open in a new tab.
 * Used by: components/player/NowPlaying, components/player/NowPlayingSheet.
 */

const TIMESTAMP = /(?<![\d:])(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(?![\d:])/g;
const DROP = 'script,style,iframe,object,embed,link,meta,form,input,button,textarea,select';

/** Seconds in a "m:ss" or "h:mm:ss" stamp, or null when the numbers cannot be a time. */
export function stampSeconds(h: string | undefined, m: string, s: string): number | null {
  const minutes = Number(m);
  const seconds = Number(s);
  if (seconds > 59 || (h !== undefined && minutes > 59)) return null;
  return (h ? Number(h) * 3600 : 0) + minutes * 60 + seconds;
}

const BLANK = /^[\s\u00a0\u200b]*$/;

/** True for an element with no text and no picture in it: an empty paragraph, a lone <br>, a <p>&nbsp;</p>. */
function isEmpty(el: Element): boolean {
  return BLANK.test(el.textContent ?? '') && !el.querySelector('img, video, audio, picture, svg');
}

/**
 * Takes the gaps out of show notes: empty paragraphs and blocks go, a run of <br> becomes one (and a <br> at the start or end of a block goes), and a run of rules becomes one rule (none at the very start or end).
 * Publishers pad their notes with these; in Literata at 1.7 line height they read as holes.
 */
export function tidy(root: HTMLElement): void {
  root.querySelectorAll('p, div, li, ul, ol, h1, h2, h3, h4, h5, h6').forEach((el) => {
    if (el.isConnected && isEmpty(el) && !el.querySelector('hr')) el.remove();
  });
  // Inline wrappers only when truly empty: a space inside one still parts two words.
  root.querySelectorAll('span, strong, b, em, i').forEach((el) => {
    if (el.isConnected && (el.textContent ?? '') === '' && !el.querySelector('img, br, hr')) el.remove();
  });
  // Runs of <br> (with only white space between) fold into one; none at the edges of a block.
  root.querySelectorAll('br').forEach((br) => {
    if (!br.isConnected) return;
    let next = br.nextSibling;
    while (next && ((next.nodeType === 3 && BLANK.test(next.nodeValue ?? '')) || (next.nodeType === 1 && (next as Element).tagName === 'BR'))) {
      const after = next.nextSibling;
      if (next.nodeType === 1) next.parentNode?.removeChild(next);
      next = after;
    }
  });
  root.querySelectorAll('br').forEach((br) => {
    const parent = br.parentElement;
    if (!parent) return;
    const siblings = Array.from(parent.childNodes).filter((n) => !(n.nodeType === 3 && BLANK.test(n.nodeValue ?? '')));
    if (siblings[0] === br || siblings[siblings.length - 1] === br) br.remove();
  });
  // Paragraphs left empty by that, and rules: one at a time, never first or last.
  root.querySelectorAll('p, div').forEach((el) => {
    if (isEmpty(el) && !el.querySelector('hr')) el.remove();
  });
  const top = () => Array.from(root.children);
  root.querySelectorAll('hr').forEach((hr) => {
    let prev = hr.previousElementSibling;
    while (prev && prev.tagName === 'HR') {
      const gone = prev;
      prev = prev.previousElementSibling;
      gone.remove();
    }
  });
  let kids = top();
  while (kids[0]?.tagName === 'HR') {
    kids[0].remove();
    kids = top();
  }
  while (kids.length && kids[kids.length - 1].tagName === 'HR') {
    kids[kids.length - 1].remove();
    kids = top();
  }
}

/** The notes as safe HTML with seek buttons (`<button data-seek="750" class="lh-ts">12:30</button>`). A stamp past `duration` (when known) stays text. */
export function notesToHtml(html: string, duration = 0): string {
  if (!html) return '';
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.body.querySelectorAll(DROP).forEach((el) => el.remove());
  // A publisher's player widget (a Play / Pause link to "#play", with a drawn icon) does nothing here, and its SVG has no size, so it filled the width as a black triangle.
  doc.body.querySelectorAll('a[role="button"][href^="#"], a[href="#play"], a[href="#pause"]').forEach((el) => el.remove());
  // Any other drawn icon without a pixel size would do the same: it goes (sized ones, and pictures, stay).
  doc.body.querySelectorAll('svg').forEach((el) => {
    const pixels = (v: string | null) => v !== null && /^\s*\d+(\.\d+)?(px)?\s*$/.test(v);
    if (!(pixels(el.getAttribute('width')) && pixels(el.getAttribute('height')))) el.remove();
  });
  doc.body.querySelectorAll('*').forEach((el) => {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      if (name.startsWith('on') || name === 'style' || ((name === 'href' || name === 'src') && /^\s*javascript:/i.test(attr.value))) el.removeAttribute(attr.name);
    }
    if (el.tagName === 'A') {
      el.setAttribute('target', '_blank');
      el.setAttribute('rel', 'noopener noreferrer');
    }
  });
  tidy(doc.body);

  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) texts.push(node as Text);
  for (const text of texts) {
    if (text.parentElement?.closest('a, button')) continue;
    const value = text.nodeValue ?? '';
    TIMESTAMP.lastIndex = 0;
    if (!TIMESTAMP.test(value)) continue;
    TIMESTAMP.lastIndex = 0;
    const frag = doc.createDocumentFragment();
    let last = 0;
    for (let m = TIMESTAMP.exec(value); m; m = TIMESTAMP.exec(value)) {
      const at = stampSeconds(m[1], m[2], m[3]);
      if (at === null || (duration > 0 && at > duration)) continue;
      frag.append(value.slice(last, m.index));
      const button = doc.createElement('button');
      button.type = 'button';
      button.className = 'lh-ts';
      button.dataset.seek = String(at);
      button.textContent = m[0];
      frag.append(button);
      last = m.index + m[0].length;
    }
    frag.append(value.slice(last));
    text.replaceWith(frag);
  }
  return doc.body.innerHTML;
}
