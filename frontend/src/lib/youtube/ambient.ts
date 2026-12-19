/**
 * @file ambient.ts
 * @description The rules behind the video page's ambient light when there is no storyboard (lib/youtube/storyboard),
 * and its clock. YouTube's picture sits in a cross-origin frame, so it can never be drawn as TV's is; this fallback
 * glow comes from the three stills YouTube takes
 * of every video, a quarter, half and three quarters of the way in (`hq1`, `hq2`, `hq3` on i.ytimg.com, the same host
 * as the thumbnails). The still nearest the playhead lights the room, so the colour drifts with the video. Also when a
 * video will end, at the speed it plays.
 * Used by: components/watch (VideoAmbient, VideoHost).
 */

export type StillIndex = 1 | 2 | 3;

/** Which of the three stills is nearest the playhead: up to 37.5 % the first, up to 62.5 % the second, then the third. */
export function stillIndex(position: number, duration: number): StillIndex {
  if (!(duration > 0)) return 1;
  const f = Math.max(0, position) / duration;
  return f < 0.375 ? 1 : f < 0.625 ? 2 : 3;
}

/** The still's address; null without a video id that looks like YouTube's. */
export function stillUrl(videoId: string | null | undefined, index: StillIndex): string | null {
  if (!videoId || !/^[\w-]{6,20}$/.test(videoId)) return null;
  return `https://i.ytimg.com/vi/${videoId}/hq${index}.jpg`;
}

/** When the video ends if it plays on at this speed (ms since the epoch); null when the length is not known. */
export function endsAt(duration: number, position: number, rate: number, now: number): number | null {
  if (!(duration > 0)) return null;
  const left = Math.max(0, duration - Math.max(0, position));
  return now + (left / (rate > 0 ? rate : 1)) * 1000;
}
