/**
 * @file logoTone.ts
 * @description Whether a channel logo is light or dark, so its tile can sit it on a plate it shows on: many logos are
 * white on transparent (Top Gear, Real Wild) and vanish on a light tile, others are black and vanish on a dark one.
 * The logo is drawn once into a small canvas and its opaque pixels averaged; the answer is kept per address. A logo
 * the browser will not let us read (no CORS) is 'unknown' and keeps the plain tile.
 * Used by: components/tv/TvView.
 */
import { useEffect, useState } from 'react';

export type LogoTone = 'light' | 'dark' | 'unknown';

/** Light when the opaque pixels are bright on average, dark when they are not; unknown when too few are opaque. */
export function toneOf(rgba: ArrayLike<number>): LogoTone {
  let sum = 0;
  let n = 0;
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    if (rgba[i + 3] < 128) continue;
    sum += (0.2126 * rgba[i] + 0.7152 * rgba[i + 1] + 0.0722 * rgba[i + 2]) / 255;
    n += 1;
  }
  if (n < 12) return 'unknown';
  const mean = sum / n;
  return mean > 0.6 ? 'light' : mean < 0.45 ? 'dark' : 'unknown';
}

const tones = new Map<string, LogoTone>();
const SIZE = 32;

function measure(url: string): Promise<LogoTone> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = SIZE;
        canvas.height = SIZE;
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve('unknown');
        ctx.drawImage(img, 0, 0, SIZE, SIZE);
        resolve(toneOf(ctx.getImageData(0, 0, SIZE, SIZE).data));
      } catch {
        resolve('unknown');
      }
    };
    img.onerror = () => resolve('unknown');
    img.src = url;
  });
}

/** The tone of a logo, 'unknown' until it is known. */
export function useLogoTone(url: string): LogoTone {
  const [tone, setTone] = useState<LogoTone>(() => tones.get(url) ?? 'unknown');
  useEffect(() => {
    if (!url || tones.has(url)) return;
    let live = true;
    void measure(url).then((t) => {
      tones.set(url, t);
      if (live) setTone(t);
    });
    return () => {
      live = false;
    };
  }, [url]);
  return tones.get(url) ?? tone;
}
