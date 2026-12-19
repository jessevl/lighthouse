/**
 * @file useStoryboard.ts
 * @description A video's storyboard (GET /youtube/:id/storyboard), asked for once per video in a visit: the glow
 * round the video and the scrubber's picture share one answer. Null while it loads, and for good when YouTube gave
 * none or the request failed (both then fall back: the glow to YouTube's three stills, the scrubber to the time
 * alone). The cache keeps the last 30 videos.
 * Used by: components/watch (VideoAmbient, VideoControls).
 */
import { useEffect, useState } from 'react';
import { api } from '@/api/client';
import type { Storyboard } from '@/types/api';

const KEEP = 30;
const known = new Map<string, Storyboard | null>();
const asking = new Map<string, Promise<Storyboard | null>>();

function ask(videoId: string): Promise<Storyboard | null> {
  let p = asking.get(videoId);
  if (!p) {
    p = api
      .getStoryboard(videoId)
      .then((sb) => (sb.unavailable || !sb.levels?.length ? null : sb))
      .catch(() => null)
      .then((sb) => {
        known.set(videoId, sb);
        asking.delete(videoId);
        while (known.size > KEEP) known.delete(known.keys().next().value as string);
        return sb;
      });
    asking.set(videoId, p);
  }
  return p;
}

export function useStoryboard(videoId: string | null | undefined): Storyboard | null {
  const [, setTick] = useState(0);
  const has = !!videoId && known.has(videoId);
  useEffect(() => {
    if (!videoId || has) return;
    let alive = true;
    void ask(videoId).then(() => alive && setTick((t) => t + 1));
    return () => {
      alive = false;
    };
  }, [videoId, has]);
  return videoId ? (known.get(videoId) ?? null) : null;
}

/** Forget every answer (tests). */
export function forgetStoryboards(): void {
  known.clear();
  asking.clear();
}
