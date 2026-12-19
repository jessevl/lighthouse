/**
 * @file lastArtwork.ts
 * @description The last picture that loaded for each show, kept on this device (at most 300 shows): a show whose feed failed to fetch has no artwork of its own, and the directory may not know it either, so its tile would fall back to the pattern until the next good fetch. A remembered address is only a fallback, never preferred over a current one.
 * Used by: components/listen/ShowArt.
 */
import { KEYS } from '@/lib/storage-keys';

const MAX = 300;
let map: Record<string, string> | null = null;

function read(): Record<string, string> {
  if (map) return map;
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEYS.lastArtwork) : null;
    const parsed = raw ? (JSON.parse(raw) as unknown) : {};
    map = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, string>) : {};
  } catch {
    map = {};
  }
  return map;
}

export function lastArtwork(feedId: string | undefined): string | null {
  return feedId ? (read()[feedId] ?? null) : null;
}

/** Remembers an address that loaded. Writes only when it changed. */
export function rememberArtwork(feedId: string, url: string): void {
  const m = read();
  if (m[feedId] === url || !/^https?:\/\//.test(url)) return;
  delete m[feedId];
  m[feedId] = url;
  const keys = Object.keys(m);
  for (const k of keys.slice(0, Math.max(0, keys.length - MAX))) delete m[k];
  try {
    localStorage.setItem(KEYS.lastArtwork, JSON.stringify(m));
  } catch {
    /* storage full: the picture just is not kept */
  }
}

/** Test hook. */
export function resetLastArtwork(): void {
  map = null;
}
