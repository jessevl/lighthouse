/**
 * @file ArtImg.tsx
 * @description A picture drawn at a known size: asks the server for the artwork resized to that size (lib/art), falls back to the original address when the sized one fails, and sits on a colour in the feed's hue, which shows until the picture has loaded (the pictures are opaque, so it is then covered). Always `decoding="async"`, with width and height when the size is known, so nothing shifts.
 * Used by: components/listen/ShowArt, components/watch/Thumb (ChannelAvatar), components/entries/EntryCard.
 */
import { useState, type ImgHTMLAttributes } from 'react';
import { artUrl, type ArtKind } from '@/lib/art';
import { hashId } from '@/lib/id-hash';
import { HUE_NAMES, hueVar } from '@frameer/lib/hues';

interface ArtImgProps extends Omit<ImgHTMLAttributes<HTMLImageElement>, 'src' | 'width' | 'height'> {
  /** The picture's own address. */
  src: string;
  /** What the server can resize it from: a feed's artwork or a story's lead picture. Without it the original is drawn. */
  kind?: ArtKind;
  id?: string;
  /** CSS pixels the picture is drawn at (its longer side); picks the width asked for. */
  px: number;
  /** Set when the box has a fixed size. */
  width?: number;
  height?: number;
  /** Seed for the placeholder hue (a feed id). */
  hue?: string;
}

export function ArtImg({ src, kind, id, px, width, height, hue, style, onError, onLoad, ...rest }: ArtImgProps) {
  const [raw, setRaw] = useState(false);
  const sized = !raw && kind ? artUrl(kind, id, px) : null;
  const bg = hue ? { backgroundColor: hueVar(HUE_NAMES[hashId(hue) % HUE_NAMES.length], 'fill') } : null;
  return (
    <img
      {...rest}
      src={sized ?? src}
      alt={rest.alt ?? ''}
      width={width}
      height={height}
      decoding="async"
      style={bg ? { ...bg, ...style } : style}
      onLoad={onLoad}
      onError={(e) => {
        if (sized) setRaw(true);
        else onError?.(e);
      }}
    />
  );
}
