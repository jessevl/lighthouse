/**
 * @file listen-passages.ts
 * @description Pure helpers for spoken stories: the text a story is spoken from and the passages it is cut into (the e2e harness and the estimate of a queued story; the server cuts the passages the voice speaks), the sections its headings make, and the time arithmetic the player needs (estimates for passages not yet spoken, seek mapping, audio durations).
 * Used by: stores/tts, components/tts/*.
 */

/** Characters spoken per second at 1x when nothing has been measured: 160 words a minute at about 6 characters a word. */
export const FALLBACK_CPS = 16;
/** Longest passage handed to the voice at once. */
export const MAX_PASSAGE_CHARS = 320;
/**
 * The first passages are shorter, so the first words play a few seconds after Listen instead of after a whole passage has rendered; while each plays, the next (larger) one renders. About one sentence, then a little more, then MAX_PASSAGE_CHARS.
 */
export const RAMP_CHARS = [140, 220] as const;

/** The most characters passage `index` may hold. */
const capFor = (index: number) => RAMP_CHARS[index] ?? MAX_PASSAGE_CHARS;

export function splitTextIntoPassages(text: string): string[] {
  const normalized = text
    .replace(/([.!?])([A-Z])/g, '$1 $2')
    .replace(/([.!?])(["'”’])(\S)/g, '$1$2 $3')
    .replace(/\n{3,}/g, '\n\n');

  const sentences = normalized
    .split(/(?<=[.!?])\s+|\n{2,}/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);

  if (sentences.length === 0) return [];

  const passages: string[] = [];
  let current = '';

  for (const sentence of sentences) {
    const isParagraphBoundary = /\n{2,}/.test(sentence);
    const joiner = isParagraphBoundary ? '\n\n' : ' ';
    const candidate = current ? `${current}${joiner}${sentence}` : sentence;
    if (candidate.length <= capFor(passages.length)) {
      current = candidate;
      continue;
    }

    if (current) passages.push(current);
    current = sentence;
  }

  if (current) passages.push(current);
  return passages;
}

/** Strips HTML and cleans the text for the voice. Block ends keep a blank line so the voice pauses. */
export function prepareTextForTTS(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');

  doc.querySelectorAll('script, style, nav, header, footer, aside').forEach((el) => el.remove());

  doc.querySelectorAll('p, div, li, blockquote, h1, h2, h3, h4, h5, h6, pre').forEach((el) => {
    if (!el.textContent?.trim()) return;
    if (!el.textContent.endsWith('\n\n')) {
      el.append('\n\n');
    }
  });

  doc.querySelectorAll('br').forEach((br) => {
    br.replaceWith('\n');
  });

  let text = doc.body.textContent || '';

  text = text
    .replace(/([.!?])([A-Z])/g, '$1 $2')
    .replace(/([.!?])(["'”’])(\S)/g, '$1$2 $3');

  text = text
    .replace(/[^\S\n]+/g, ' ')
    .replace(/\n\s+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  text = text.replace(/https?:\/\/[^\s]+/g, '');

  if (text.length > 50000) {
    text = text.substring(0, 50000) + '...';
  }

  return text;
}

/** The headings of a story (h1 to h6), in order, as spoken (whitespace collapsed). A parallel pass: it does not change how the text is split. */
export function extractHeadings(html: string): string[] {
  if (!html) return [];
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script, style, nav, header, footer, aside').forEach((el) => el.remove());
  const out: string[] = [];
  doc.querySelectorAll('h1, h2, h3, h4, h5, h6').forEach((el) => {
    const title = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (title) out.push(title);
  });
  return out;
}

export interface ListenSection {
  title: string;
  passageIndex: number;
}

/** Places each heading at the first passage (from the previous heading on) that contains it. Headings that cannot be found are dropped. */
export function sectionsFor(headings: string[], passages: string[]): ListenSection[] {
  const sections: ListenSection[] = [];
  let from = 0;
  for (const title of headings) {
    const flat = title.replace(/\s+/g, ' ');
    let found = -1;
    for (let i = from; i < passages.length; i++) {
      if (passages[i].replace(/\s+/g, ' ').includes(flat)) {
        found = i;
        break;
      }
    }
    if (found === -1) continue;
    sections.push({ title, passageIndex: found });
    from = found;
  }
  return sections;
}

/** The section a passage belongs to: the last one that starts at or before it, or -1. */
export function currentSectionIndex(sections: ListenSection[], passageIndex: number): number {
  let current = -1;
  sections.forEach((section, i) => {
    if (section.passageIndex <= passageIndex) current = i;
  });
  return current;
}

/** Characters per second measured from the passages already rendered, or the fallback. */
export function measuredCps(passages: string[], durations: Record<number, number>): number {
  let chars = 0;
  let seconds = 0;
  for (const key of Object.keys(durations)) {
    const i = Number(key);
    const d = durations[i];
    if (passages[i] && d > 0) {
      chars += passages[i].length;
      seconds += d;
    }
  }
  return chars > 0 && seconds > 0 ? chars / seconds : FALLBACK_CPS;
}

/** Seconds (at 1x) each passage takes: its measured duration, else an estimate from its length. */
export function passageSeconds(passages: string[], durations: Record<number, number>): number[] {
  const cps = measuredCps(passages, durations);
  return passages.map((p, i) => (durations[i] > 0 ? durations[i] : p.length / cps));
}

export function totalSeconds(passages: string[], durations: Record<number, number>): number {
  return passageSeconds(passages, durations).reduce((a, b) => a + b, 0);
}

/** Seconds (at 1x) played when passage `index` is `offset` seconds in. */
export function elapsedSeconds(passages: string[], durations: Record<number, number>, index: number, offset: number): number {
  const secs = passageSeconds(passages, durations);
  let sum = 0;
  for (let i = 0; i < Math.min(index, secs.length); i++) sum += secs[i];
  return sum + Math.max(0, Math.min(offset, secs[index] ?? offset));
}

/** The passage and offset that `seconds` (at 1x, from the start) falls in; clamped to the story. */
export function locate(passages: string[], durations: Record<number, number>, seconds: number): { index: number; offset: number } {
  const secs = passageSeconds(passages, durations);
  if (secs.length === 0) return { index: 0, offset: 0 };
  let remaining = Math.max(0, seconds);
  for (let i = 0; i < secs.length; i++) {
    if (remaining < secs[i] || i === secs.length - 1) return { index: i, offset: Math.min(remaining, secs[i]) };
    remaining -= secs[i];
  }
  return { index: secs.length - 1, offset: 0 };
}

/** m:ss, or h:mm:ss from an hour. */
export function formatClock(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

/** The duration in seconds of a PCM WAV blob (what the voice produces), or null when it is not one. */
export async function wavDuration(blob: Blob): Promise<number | null> {
  try {
    const head = new DataView(await blob.slice(0, 64).arrayBuffer());
    if (head.byteLength < 44 || head.getUint32(0) !== 0x52494646) return null; // "RIFF"
    const channels = head.getUint16(22, true);
    const sampleRate = head.getUint32(24, true);
    const bits = head.getUint16(34, true);
    if (!channels || !sampleRate || !bits) return null;
    // The data chunk normally follows the 16 byte fmt chunk; otherwise take the rest of the file.
    let dataBytes = blob.size - 44;
    if (head.getUint32(36) === 0x64617461) dataBytes = Math.min(head.getUint32(40, true), blob.size - 44);
    return dataBytes / (sampleRate * channels * (bits / 8));
  } catch {
    return null;
  }
}

/** The duration in seconds of a spoken passage (MP3 from the server voice; a WAV in the e2e harness), or null. */
export async function audioDuration(blob: Blob): Promise<number | null> {
  const wav = await wavDuration(blob);
  if (wav) return wav;
  try {
    const Ctx = (globalThis as unknown as { OfflineAudioContext?: typeof OfflineAudioContext }).OfflineAudioContext;
    if (!Ctx) return null;
    const decoded = await new Ctx(1, 1, 24000).decodeAudioData(await blob.arrayBuffer());
    return decoded.duration > 0 ? decoded.duration : null;
  } catch {
    return null;
  }
}

/** A silent mono WAV of `seconds` (the e2e harness's stand-in for the voice). */
export function silentWav(seconds: number, sampleRate = 8000): Blob {
  const samples = Math.max(1, Math.round(seconds * sampleRate));
  const buffer = new ArrayBuffer(44 + samples * 2);
  const v = new DataView(buffer);
  const tag = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  tag(0, 'RIFF');
  v.setUint32(4, 36 + samples * 2, true);
  tag(8, 'WAVE');
  tag(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  tag(36, 'data');
  v.setUint32(40, samples * 2, true);
  return new Blob([buffer], { type: 'audio/wav' });
}
