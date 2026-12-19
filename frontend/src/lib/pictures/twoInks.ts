/**
 * @file twoInks.ts
 * @description The e-ink rule for a clay picture, applied to its pixels after the scene is drawn: exactly black, #9a9a9a and white (plus the transparent paper around it). Every opaque pixel is sorted into one of the three by its brightness, and where two tones meet the lighter pixel becomes black, so faces are told apart by a line and not by a grey the panel cannot show. Pure: it works on the canvas' RGBA bytes.
 * Used by: components/pictures/LhClay (under e-ink).
 */

export const INK_GREY = 0x9a;
/** Brightness (0 to 255) under which a pixel is black, and from which it is white; between the two it is the grey ink. */
export const BLACK_BELOW = 110;
export const WHITE_FROM = 230;
/** Two neighbouring pixels whose brightness differs by this much are two faces, even when both fall in the same ink: the lighter one gets the line. */
export const FACE_STEP = 22;

/** Tones, darkest first. A transparent pixel is -1: never inked, and every opaque neighbour of it draws the outline. */
const TRANSPARENT = -1;
const BLACK = 0;
const GREY = 1;
const WHITE = 2;

/** Brightness as it looks on white paper (edge pixels carry partial alpha), or -1 for the paper itself. */
function lumOf(r: number, g: number, b: number, a: number): number {
  if (a < 128) return -1;
  const k = a / 255;
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) * k + 255 * (1 - k);
}
function toneOf(lum: number): number {
  return lum < 0 ? TRANSPARENT : lum < BLACK_BELOW ? BLACK : lum < WHITE_FROM ? GREY : WHITE;
}

/**
 * Rewrites `data` (RGBA, row after row) in place to the two inks. `line` is the outline width in pixels (at least 1): the lighter pixel of
 * every meeting of two tones is inked, then thickened inward to that width.
 */
export function twoInks(data: Uint8ClampedArray, width: number, height: number, line = 1): void {
  const n = width * height;
  const lum = new Float32Array(n);
  const tone = new Int8Array(n);
  for (let i = 0; i < n; i++) {
    lum[i] = lumOf(data[i * 4], data[i * 4 + 1], data[i * 4 + 2], data[i * 4 + 3]);
    tone[i] = toneOf(lum[i]);
  }

  // Where two tones (or two faces a step apart) meet, the lighter pixel is a line pixel; the paper's neighbours are always line pixels.
  let edge = new Uint8Array(n);
  const meets = (t: number, l: number, x: number, y: number): boolean => {
    if (x < 0 || y < 0 || x >= width || y >= height) return false;
    const o = tone[y * width + x];
    if (o === TRANSPARENT) return true;
    return (o !== t && o < t) || (o === t && l - lum[y * width + x] >= FACE_STEP);
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const t = tone[y * width + x];
      if (t === TRANSPARENT || t === BLACK) continue;
      const l = lum[y * width + x];
      if (meets(t, l, x - 1, y) || meets(t, l, x + 1, y) || meets(t, l, x, y - 1) || meets(t, l, x, y + 1)) edge[y * width + x] = 1;
    }
  }
  // Thicken the line into the object (never onto the paper).
  for (let pass = 1; pass < line; pass++) {
    const next = edge.slice();
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = y * width + x;
        if (edge[i] || tone[i] === TRANSPARENT) continue;
        if ((x > 0 && edge[i - 1]) || (x < width - 1 && edge[i + 1]) || (y > 0 && edge[i - width]) || (y < height - 1 && edge[i + width])) next[i] = 1;
      }
    }
    edge = next;
  }

  for (let i = 0; i < n; i++) {
    const t = tone[i];
    const o = i * 4;
    if (t === TRANSPARENT) {
      data[o + 3] = 0;
      continue;
    }
    const v = edge[i] || t === BLACK ? 0 : t === GREY ? INK_GREY : 255;
    data[o] = v;
    data[o + 1] = v;
    data[o + 2] = v;
    data[o + 3] = 255;
  }
}
