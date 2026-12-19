/**
 * @file art.ts
 * @description The address of a picture at the size it is drawn: the server resizes a feed's artwork or a story's lead picture (GET /art/{key}/{kind}/{id}?w=), so a 3,000 px original is not decoded for a 20 px tile. The width is the drawn size times the device pixel ratio, rounded up to one of the served widths. Without the account's key (not signed in yet, an older session) the original address stands in. Pure apart from reading the sign-in and the pixel ratio.
 * Used by: components/ui/ArtImg.
 */
import { buildBackendUrl } from '@/api/base-url';
import { useAuthStore } from '@/stores/auth';

/** The widths the server serves; keep in step with backend/internal/artwork. */
export const ART_WIDTHS = [64, 128, 256, 512, 1024] as const;

/** The smallest served width that is at least `want` CSS-pixels-times-ratio (the largest when none is). */
export function pickArtWidth(want: number): number {
  return ART_WIDTHS.find((w) => w >= want) ?? ART_WIDTHS[ART_WIDTHS.length - 1];
}

export type ArtKind = 'feed' | 'entry';

/** The sized address of a picture, or null when there is no key or the id is not usable. `ratio` defaults to the screen's, capped at 3. */
export function artUrl(kind: ArtKind, id: string | undefined, px: number, ratio?: number, key?: string | null): string | null {
  const k = key === undefined ? useAuthStore.getState().user?.art_key : key;
  if (!k || !id || !/^[A-Za-z0-9]{1,32}$/.test(id)) return null;
  const dpr = ratio ?? (typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1);
  const w = pickArtWidth(Math.ceil(px * Math.min(Math.max(dpr, 1), 3)));
  return buildBackendUrl(`/art/${k}/${kind}/${id}?w=${w}`);
}
