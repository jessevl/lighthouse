/**
 * @file useTvKeys.ts
 * @description Live TV's keys, a remote control on the keyboard, while the TV page shows (or the picture is full
 * screen away from it): ↑ ↓ (and Page Up, Page Down) change channel, digits type a channel number, Backspace goes back
 * to the channel before, Space or K plays and pauses, ← → set the volume, M mutes, F goes full screen, P floats the
 * TV (desktop), I opens the system's picture-in-picture window, C turns captions on and off, D dims the lights (as on the video page), S steps
 * through the sleep timer, G switches between the channels and the guide. Taken in the capture phase: the page owns
 * these keys while it shows (a list's own arrow keys further up would take them first).
 * Used by: components/tv (TvView, TvHost).
 */
import { closestOf } from '@/lib/event-target';
import { useEffect } from 'react';
import { tvEngine, useTvStore } from '@/lib/tv/engine';

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el && (el.isContentEditable || /^(input|textarea|select)$/i.test(el.tagName)) && (el as HTMLInputElement).type !== 'range';
}

export function useTvKeys(active: boolean, opts: { onFloat?: () => void; onKey?: () => void; onBack?: () => void } = {}): void {
  const { onFloat, onKey, onBack } = opts;
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return;
      const target = e.target as HTMLElement | null;
      const onControl = closestOf(target, 'button, a, [role="slider"], input');
      const s = useTvStore.getState();
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (/^\d$/.test(key)) tvEngine.typeDigit(key);
      else
        switch (key) {
          case 'Escape':
            // Full screen and open menus take Escape first; on the page it goes back to the guide.
            if (!onBack || document.fullscreenElement) return;
            onBack();
            break;
          case 'ArrowUp':
          case 'PageUp':
            tvEngine.zap(-1);
            break;
          case 'ArrowDown':
          case 'PageDown':
            tvEngine.zap(1);
            break;
          case 'ArrowLeft':
          case 'ArrowRight':
            if (closestOf(target, 'input[type="range"]')) return;
            if (!s.channel) return;
            tvEngine.nudgeVolume(key === 'ArrowLeft' ? -0.1 : 0.1);
            break;
          case 'Backspace':
            tvEngine.recall();
            break;
          case ' ':
            if (onControl) return;
            tvEngine.toggle();
            break;
          case 'k':
            tvEngine.toggle();
            break;
          case 'm':
            tvEngine.toggleMute();
            break;
          case 'f':
            if (!s.channel) return;
            tvEngine.toggleFullscreen();
            break;
          case 'p':
            if (!onFloat || !s.channel) return;
            onFloat();
            break;
          case 'i':
            if (!s.channel) return;
            tvEngine.togglePip();
            break;
          case 'c':
            if (!s.channel) return;
            tvEngine.toggleCaptions();
            break;
          case 'd':
            tvEngine.toggleLights();
            break;
          case 's':
            if (!s.channel) return;
            tvEngine.cycleSleep();
            break;
          case 'g':
            tvEngine.setView(s.view === 'guide' ? 'channels' : 'guide');
            break;
          default:
            return;
        }
      onKey?.();
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [active, onFloat, onKey, onBack]);
}
