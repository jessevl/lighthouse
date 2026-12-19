/**
 * @file coastSky.ts
 * @description What the coast draws above and around the island: the sun low on one side or the night's stars, two or three drifting clouds, a gull crossing now and then, and the lamp's beam. Where the clouds and the gull are, and where the beam points, come from lib/pictures/coastSky; this file only draws them. Under e-ink none of it is drawn.
 *
 * Used by: scenes/coast.
 */
import { hash, type ClayPalette, type Phase } from '@frameer/clay/clay';
import { mix } from '@frameer/icons/palette';
import { CLOUDS, cloudX, gullProgress, type BeamAim } from '@/lib/pictures/coastSky';
import { dot } from '@frameer/clay/draw';
import { CLOUD_WHITE, COAST_BEAM_DAY_RGB, COAST_BEAM_RGB, LAMP_TOP } from './colours';

function cloud(c: CanvasRenderingContext2D, x: number, y: number, r: number, pal: ClayPalette): void {
  const parts = [[0, 0, 1], [-0.95, 0.25, 0.7], [0.95, 0.22, 0.75], [0.35, -0.45, 0.72]] as const;
  for (const [u, v, k] of parts) {
    const R = r * k;
    const g = c.createRadialGradient(x + u * r - R * 0.3, y + v * r - R * 0.45, R * 0.1, x + u * r, y + v * r, R);
    g.addColorStop(0, pal.dark ? pal.g[2] : CLOUD_WHITE);
    g.addColorStop(1, pal.dark ? pal.g[4] : pal.g[2]);
    c.beginPath();
    c.arc(x + u * r, y + v * r, R, 0, Math.PI * 2);
    c.fillStyle = g;
    c.fill();
  }
}

function gull(c: CanvasRenderingContext2D, x: number, y: number, s: number, flap: number, colour: string): void {
  c.beginPath();
  c.moveTo(x - s, y - flap * s * 0.5);
  c.quadraticCurveTo(x - s * 0.45, y - s * 0.55 - flap * s * 0.2, x, y);
  c.quadraticCurveTo(x + s * 0.45, y - s * 0.55 - flap * s * 0.2, x + s, y - flap * s * 0.5);
  c.strokeStyle = colour;
  c.lineWidth = Math.max(1.3, s * 0.16);
  c.lineCap = 'round';
  c.stroke();
}

/** The sky: the sun (morning low on the left, evening on the right) or stars at night, the clouds on their drift, and the gull. `t` is 0 in a still frame: the clouds stand at their places and no gull flies. */
export function drawSky(c: CanvasRenderingContext2D, pal: ClayPalette, phase: Phase, w: number, h: number, s: number, t: number): void {
  const G = pal.g;
  if (phase === 'morning' || phase === 'evening') {
    const sx = w * (phase === 'morning' ? 0.12 : 0.88);
    const sy = h * (phase === 'morning' ? 0.2 : 0.24);
    const R = s * 0.34;
    const g = c.createRadialGradient(sx, sy, 0, sx, sy, R * 3.4);
    g.addColorStop(0, `rgba(${pal.warm},.3)`);
    g.addColorStop(1, `rgba(${pal.warm},0)`);
    c.fillStyle = g;
    c.fillRect(sx - R * 3.4, sy - R * 3.4, R * 6.8, R * 6.8);
    dot(c, sx, sy, R, mix(pal.coralLight, LAMP_TOP, 0.75));
  }
  if (phase === 'night') {
    for (let i = 0; i < 12; i++) {
      const x = w * (0.04 + 0.92 * hash(i * 3.1));
      const y = h * (0.04 + 0.3 * hash(i * 7.3));
      // Keep the stars off the lighthouse's side of the picture.
      if (Math.abs(x - w * 0.46) < w * 0.07 && y > h * 0.1) continue;
      dot(c, x, y, Math.max(1, s * 0.03) * (i % 3 ? 1 : 1.5), pal.dark ? G[1] : G[4]);
    }
  }
  CLOUDS.forEach((cl, i) => {
    if (phase === 'night' && i === 2) return;
    c.globalAlpha = phase === 'night' ? 0.55 : 0.92;
    cloud(c, cloudX(i, t) * w, h * cl.y + s * 0.2, s * cl.r, pal);
    c.globalAlpha = 1;
  });
  const k = gullProgress(t);
  if (k !== null) {
    c.globalAlpha = Math.min(1, k * 6, (1 - k) * 6);
    const gx = -20 + k * (w + 40);
    const gy = h * 0.2 + Math.sin(k * 8) * s * 0.12;
    gull(c, gx, gy, s * 0.2, Math.sin(t / 150), G[6]);
    gull(c, gx - s * 0.6, gy + s * 0.25, s * 0.13, Math.sin(t / 150 + 1.2), G[5]);
    c.globalAlpha = 1;
  }
}

/** The lamp's beam from (lx, ly) along `aim`: short and soft, fading along its length so it reads as light and not as a shape. */
export function drawBeam(c: CanvasRenderingContext2D, pal: ClayPalette, late: boolean, lx: number, ly: number, aim: BeamAim, s: number): void {
  const len = Math.hypot(aim.x, aim.y);
  if (aim.lit < 0.02 || len < s * 0.4) return;
  const ux = aim.x / len;
  const uy = aim.y / len;
  const spread = 0.3 * s;
  const rgb = late || pal.dark ? COAST_BEAM_RGB : COAST_BEAM_DAY_RGB;
  const g = c.createLinearGradient(lx, ly, lx + aim.x, ly + aim.y);
  g.addColorStop(0, `rgba(${rgb},${(late || pal.dark ? 0.38 : 0.3) * aim.lit})`);
  g.addColorStop(1, `rgba(${rgb},0)`);
  c.save();
  c.globalCompositeOperation = late || pal.dark ? 'screen' : 'multiply';
  c.beginPath();
  c.moveTo(lx - uy * 2, ly + ux * 2);
  c.lineTo(lx + aim.x - uy * spread, ly + aim.y + ux * spread);
  c.lineTo(lx + aim.x + uy * spread, ly + aim.y - ux * spread);
  c.lineTo(lx + uy * 2, ly - ux * 2);
  c.closePath();
  c.fillStyle = g;
  c.fill();
  c.restore();
}
