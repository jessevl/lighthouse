/**
 * @file lineup.ts
 * @description The TV lineup's pure rules: the shelves (Nature, History and science, Travel and motoring, Slow and
 * cosy, Concerts, then News, each in the server's order), the channel numbers (1 up, in shelf order, as a TV numbers its
 * channels; favourites keep their number), zapping to the next or previous channel in that order (wrapping round; the
 * server only lists channels that answered), what of the lineup this browser can decode (playableHere: HEVC is left
 * out where it cannot be played), and whether this browser plays HLS itself (Safari, Chrome from 2025;
 * Firefox does not, and the view says so).
 * Used by: lib/tv/engine, lib/tv/suggest, components/tv.
 */
import type { TvChannel } from '@/types/api';

export interface Shelf {
  group: TvChannel['group'] | 'favourites';
  label: string;
  channels: TvChannel[];
}

export const GROUP_LABELS: Record<TvChannel['group'], string> = {
  nature: 'Nature',
  knowledge: 'History and science',
  travel: 'Travel and motoring',
  cosy: 'Slow and cosy',
  concerts: 'Concerts',
  news: 'News',
};
const ORDER: TvChannel['group'][] = ['nature', 'knowledge', 'travel', 'cosy', 'concerts', 'news'];

/** The shelves in a fixed order, each in the lineup's order; an empty one is left out. */
export function shelvesOf(channels: readonly TvChannel[]): Shelf[] {
  return ORDER
    .map((group) => ({ group, label: GROUP_LABELS[group], channels: channels.filter((c) => c.group === group) }))
    .filter((s) => s.channels.length > 0);
}

/** The channels in shelf order: the order of the numbers and of zapping. */
export function ordered(channels: readonly TvChannel[]): TvChannel[] {
  return shelvesOf(channels).flatMap((s) => s.channels);
}

/** Each channel's number, 1 up in shelf order. */
export function numbersOf(channels: readonly TvChannel[]): Map<string, number> {
  return new Map(ordered(channels).map((c, i) => [c.id, i + 1]));
}

/** The channel with number `n`, or null. */
export function byNumber(channels: readonly TvChannel[], n: number): TvChannel | null {
  return ordered(channels)[n - 1] ?? null;
}

/** The channel `step` places on from `currentId` in shelf order, wrapping round; the first when none is current. */
export function zap(channels: readonly TvChannel[], currentId: string | null, step: 1 | -1): TvChannel | null {
  const onAir = ordered(channels).filter((c) => c.streams.length > 0);
  if (onAir.length === 0) return null;
  const at = onAir.findIndex((c) => c.id === currentId);
  if (at < 0) return onAir[0];
  return onAir[(at + step + onAir.length) % onAir.length];
}

// The video codecs a browser may lack. H.264 (avc1, avc3) is not asked about: every browser that plays HLS itself
// decodes it, and playlists often name it in an old form ("avc1.77.30") that canPlayType does not understand.
const DOUBTFUL_CODEC = /^(hvc1|hev1|av01|vp09|dvh1|dvhe)/i;

/**
 * The lineup with only what this browser can decode: a stream whose video codec it cannot play (HEVC, in most
 * browsers without the hardware for it) is left out, and a channel left with none goes.
 */
export function playableHere<T extends { channels: TvChannel[] }>(listing: T, canPlayType: (type: string) => string): T {
  const decodes = (codecs: string | undefined) =>
    !codecs ||
    codecs
      .split(',')
      .map((c) => c.trim())
      .filter((c) => DOUBTFUL_CODEC.test(c))
      .every((c) => canPlayType(`video/mp4; codecs="${c}"`) !== '');
  const channels = listing.channels
    .map((c) => {
      const keep = c.streams.map((_, i) => i).filter((i) => decodes(c.codecs?.[i]));
      return keep.length === c.streams.length ? c : { ...c, streams: keep.map((i) => c.streams[i]), codecs: c.codecs ? keep.map((i) => c.codecs?.[i] ?? '') : undefined };
    })
    .filter((c) => c.streams.length > 0);
  return { ...listing, channels };
}

/** Whether a media element plays HLS playlists natively here. */
export function playsHls(canPlayType: (type: string) => string): boolean {
  return canPlayType('application/vnd.apple.mpegurl') !== '' || canPlayType('application/x-mpegURL') !== '';
}
