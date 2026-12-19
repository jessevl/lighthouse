/**
 * @file VideoAmbient.tsx
 * @description Ambient light round the video, as TV's: the room takes the picture's colours. YouTube's picture cannot
 * be read (it lives in a cross-origin frame), so the light comes from the video's storyboard (useStoryboard): the
 * small frame for the moment playing, one every couple of seconds, blown up and blurred behind the frame. Without a
 * storyboard it falls back to YouTube's three stills of the video, the one nearest the playhead (lib/youtube/ambient).
 * Two layers take turns and cross-fade, so the light drifts rather than jumps; a sheet is loaded before it is shown,
 * and one that does not load leaves the light as it was. The video's thumbnail lights the room until the first frame
 * arrives. The stylesheet shows it only with the lights down, the same in every theme; never on the phone, in
 * e-ink, while listening only, or while the video is elsewhere (the band, the floating window).
 * Used by: components/watch/VideoPage (inside the stage's frame).
 */
import { useEffect, useState, type CSSProperties } from 'react';
import { stillIndex, stillUrl } from '@/lib/youtube/ambient';
import { videoIdOf } from '@/lib/youtube/engine';
import { useVideoStore } from '@/lib/youtube/store';
import { frameIndexAt, frameOf, frameStyle, levelFor } from '@/lib/youtube/storyboard';
import { useStoryboard } from './useStoryboard';

const cssUrl = (u: string) => `url("${u.replace(/["\\\n]/g, '')}")`;
const cover = (u: string): CSSProperties => ({ backgroundImage: cssUrl(u), backgroundSize: 'cover', backgroundPosition: 'center' });
/** Sheets already loaded in this visit: shown at once. */
const loaded = new Set<string>();

export function VideoAmbient({ entryId }: { entryId: string }) {
  const entry = useVideoStore((s) => (s.entry?.id === entryId ? s.entry : null));
  const videoId = entry ? videoIdOf(entry) : null;
  const board = useStoryboard(videoId);
  const level = levelFor(board?.levels, 60);
  // What the light shows now: a storyboard frame, else a still. Numbers, so the store's ticks re-render only on a change.
  const frame = useVideoStore((s) => frameIndexAt(level, s.position));
  const still = useVideoStore((s) => stillIndex(s.position, s.duration || s.entry?.duration || 0));
  const shown = useVideoStore((s) => s.target === 'stage' && !s.listenOnly);
  const poster = entry?.image_url ?? null;
  const [layers, setLayers] = useState<{ looks: [CSSProperties | null, CSSProperties | null]; keys: [string | null, string | null]; front: 0 | 1 }>({ looks: [null, null], keys: [null, null], front: 0 });

  useEffect(() => {
    let look: CSSProperties | null = null;
    let sheet: string | null;
    let key: string;
    const f = frameOf(level, frame);
    if (f) {
      look = frameStyle(f);
      sheet = f.sheet;
      key = `${f.sheet}#${f.index}`;
    } else {
      key = `still${still}`;
      sheet = stillUrl(videoId, still);
      if (sheet) look = cover(sheet);
    }
    if (!look || !sheet) return;
    const swap = () =>
      setLayers((l) => {
        if (l.keys[l.front] === key) return l;
        const back = l.front === 0 ? 1 : 0;
        const looks: [CSSProperties | null, CSSProperties | null] = [...l.looks];
        const keys: [string | null, string | null] = [...l.keys];
        looks[back] = look;
        keys[back] = key;
        return { looks, keys, front: back };
      });
    if (loaded.has(sheet)) {
      swap();
      return;
    }
    let alive = true;
    const img = new Image();
    const src = sheet;
    img.onload = () => {
      loaded.add(src);
      if (alive) swap();
    };
    img.src = src;
    return () => {
      alive = false;
      img.onload = null;
    };
  }, [frame, level, still, videoId]);

  const [a, b] = layers.looks;
  const first = a ?? b ?? (poster ? cover(poster) : null);
  return (
    <span className="wt-ambient" data-lit={(shown && !!first) || undefined} data-source={frame >= 0 ? 'storyboard' : 'stills'} aria-hidden="true" data-testid="video-ambient">
      <span style={a ?? (poster ? cover(poster) : undefined)} data-front={layers.front === 0 || undefined} />
      <span style={b ?? undefined} data-front={layers.front === 1 || undefined} />
    </span>
  );
}
