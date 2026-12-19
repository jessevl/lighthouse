/**
 * @file TvAmbient.tsx
 * @description Ambient light: the picture's colours spilling softly round the screen, as a TV against a wall in a
 * dim room. Every second and a half the picture is drawn into a tiny canvas (32 × 18), which the stylesheet blows up
 * and blurs behind the screen; two canvases take turns and cross-fade, so the light drifts rather than jumps. It is
 * the video page's ambient light (VideoAmbient; the same `wt-ambient` in watch.css): it shows only with the lights
 * down, only while the picture plays on the page, and draws nothing while the tab is hidden or the lights are up. A
 * cross-origin picture can be drawn though never read, so nothing is read back.
 * Used by: components/tv/TvView (inside the screen's frame).
 */
import { useEffect, useRef, useState } from 'react';
import { tvEngine, useTvStore } from '@/lib/tv/engine';
import { useVideoLayout } from '@/lib/youtube/layout';

const EVERY_MS = 1500;

export function TvAmbient() {
  const playing = useTvStore((s) => s.playing);
  const onStage = useTvStore((s) => s.target === 'stage');
  const lights = useVideoLayout((s) => s.lights);
  const a = useRef<HTMLCanvasElement>(null);
  const b = useRef<HTMLCanvasElement>(null);
  const [front, setFront] = useState(0);
  const [lit, setLit] = useState(false);

  useEffect(() => {
    if (!playing || !onStage || !lights) return;
    let turn = 0;
    const draw = () => {
      if (document.hidden) return;
      const video = tvEngine.element();
      if (video.readyState < 2) return;
      const canvas = (turn % 2 === 0 ? a : b).current;
      const ctx = canvas?.getContext('2d');
      if (!canvas || !ctx) return;
      try {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      } catch {
        return;
      }
      setFront(turn % 2);
      setLit(true);
      turn += 1;
    };
    draw();
    const id = window.setInterval(draw, EVERY_MS);
    return () => window.clearInterval(id);
  }, [playing, onStage, lights]);

  return (
    <span className="wt-ambient" data-lit={(lit && playing && onStage) || undefined} aria-hidden="true">
      <canvas ref={a} width={32} height={18} data-front={front === 0 || undefined} />
      <canvas ref={b} width={32} height={18} data-front={front === 1 || undefined} />
    </span>
  );
}
