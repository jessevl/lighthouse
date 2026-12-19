/**
 * @file launch-params.ts
 * @description What the address the app was opened with asks for. Two ways in, both from public/manifest.json:
 * the home-screen shortcuts open `/?section=today|listen|watch|books`, and the Web Share Target opens
 * `/?url=…&text=…&title=…` when something is shared to Lighthouse, which opens Add with the shared link. Android
 * often puts the link in `text` ("A title https://…") rather than `url`, so the first http(s) address in `url`,
 * then `text`, then `title` is the one taken. Anything else is ignored. Pure; routes/_app.tsx acts on it once
 * and takes the query off the address.
 * A shared link now asks first (Read later, or Follow); `/?save=<address>` is the bookmarklet's way (Settings › Feeds) and saves at once.
 * Used by: routes/_app.tsx.
 */
import type { NavTab } from '@/components/layout/AppLayout';

export interface LaunchRequest {
  section?: Exclude<NavTab, 'feeds'>;
  /** A link shared to the app: Add opens with it. */
  sharedUrl?: string;
  /** A link the bookmarklet sends (`/?save=…`): it is saved to Read later at once. */
  saveUrl?: string;
}

/** The sections a shortcut opens (Feeds is a phone screen, not a section to land on). */
const SECTIONS: readonly string[] = ['today', 'listen', 'watch', 'books'];

/** The first http(s) address in a piece of text, without the punctuation that often trails it. */
export function firstLink(text: string | null | undefined): string | undefined {
  const match = /https?:\/\/[^\s<>"]+/i.exec(text ?? '');
  if (!match) return undefined;
  const link = match[0].replace(/[),.;:!?'\]]+$/, '');
  try {
    return new URL(link).href;
  } catch {
    return undefined;
  }
}

export function parseLaunch(search: string): LaunchRequest {
  const params = new URLSearchParams(search);
  const out: LaunchRequest = {};
  const section = params.get('section');
  if (section && SECTIONS.includes(section)) out.section = section as LaunchRequest['section'];
  const shared = firstLink(params.get('url')) ?? firstLink(params.get('text')) ?? firstLink(params.get('title'));
  if (shared) out.sharedUrl = shared;
  const save = firstLink(params.get('save'));
  if (save) out.saveUrl = save;
  return out;
}

/** True when the address carries something parseLaunch reads, so the query is worth clearing. */
export function hasLaunchParams(search: string): boolean {
  const params = new URLSearchParams(search);
  return ['section', 'url', 'text', 'title', 'save'].some((key) => params.has(key));
}
