/**
 * @file ShowArt.tsx
 * @description A show's picture, square: the feed's own artwork, else the podcast artwork the server finds, else the last picture that loaded for it (kept on this device, for a show whose fetch failed), else the patterned tile in the feed's hue. Decorative: the name is always beside it. E-ink draws pictures in grayscale (listen.css).
 * Used by: ListenPane, UpNext, NewView, Downloaded, History, ShowPage, ManageShows.
 */
import { useEffect, useState } from 'react';
import { LineIcon } from '@/icons/LineIcon';
import { getCachedPodcastArtwork, getPodcastArtwork } from '@/api/podcastArtwork';
import { lastArtwork, rememberArtwork } from '@/lib/lastArtwork';
import { ArtImg } from '@/components/ui/ArtImg';
import { FeedPattern } from '@/components/ui/FeedPattern';
import type { Feed } from '@/types/api';

interface ShowArtProps {
  feed: Pick<Feed, 'id' | 'title' | 'artwork_url'> | undefined;
  /** Pixels. */
  size: number;
  /** Corner radius in pixels; defaults to a fifth of the size. */
  radius?: number;
}

export function ShowArt({ feed, size, radius }: ShowArtProps) {
  const feedId = feed?.id;
  const own = feed?.artwork_url || null;
  const [found, setFound] = useState<string | null>(() => (feedId != null && !own ? getCachedPodcastArtwork(feedId, size * 2) : null));
  const [broken, setBroken] = useState(false);

  // A different picture source gets a fresh chance to load.
  const sourceKey = `${own ?? ''}|${feedId ?? ''}|${feed?.title ?? ''}|${size}`;
  const [seenKey, setSeenKey] = useState(sourceKey);
  if (seenKey !== sourceKey) {
    setSeenKey(sourceKey);
    setBroken(false);
  }

  useEffect(() => {
    if (own || feedId == null) return;
    let live = true;
    void getPodcastArtwork(feedId, feed?.title ?? '', size * 2).then((url) => {
      if (live) setFound(url);
    });
    return () => {
      live = false;
    };
  }, [own, feedId, feed?.title, size]);

  // A show whose fetch failed has no picture of its own: the last one that loaded stands in.
  const remembered = lastArtwork(feedId);
  const primary = own ?? found;
  const src = !primary || broken ? remembered : primary;
  return (
    <span className="lh-art" aria-hidden="true" style={{ width: size, height: size, borderRadius: radius ?? Math.round(size / 5) }}>
      {src && !(broken && src === primary) ? (
        <ArtImg
          src={src}
          kind={src === own ? 'feed' : undefined}
          id={feedId}
          px={size}
          hue={feedId}
          loading="lazy"
          width={size}
          height={size}
          onLoad={() => feedId != null && src === primary && rememberArtwork(feedId, src)}
          onError={() => setBroken(true)}
        />
      ) : feedId != null ? (
        <FeedPattern feedId={feedId} width={size} height={size} />
      ) : (
        <LineIcon name="podcast" size={Math.round(size / 2)} />
      )}
    </span>
  );
}

/** The tile for something that is not a show: a story read aloud (its first letter). */
export function PlainArt({ size, letter }: { size: number; letter?: string }) {
  return (
    <span className="lh-art lh-art-plain" aria-hidden="true" style={{ width: size, height: size, borderRadius: Math.round(size / 5) }}>
      <span className="lh-art-letter" style={{ fontSize: Math.round(size * 0.36) }}>{(letter || '').trim().charAt(0).toUpperCase()}</span>
    </span>
  );
}
