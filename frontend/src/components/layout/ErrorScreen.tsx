/**
 * @file ErrorScreen.tsx
 * @description "That didn't load.": what the app shows when a route throws. The lighthouse stands with its lamp out; "Try again" lights the lamp for 600 ms (at once under reduced motion or e-ink), then resets the route's error and asks the router to load again. The edition and the reading lists are kept on the device, and the line says so. The button takes focus when the screen appears. It carries its own ThemeInitializer, because the root component, which normally holds it, is the one that failed.
 * The picture is decoration; the words carry the meaning.
 *
 * Used by: routes/__root (errorComponent).
 */
/* eslint-disable react-refresh/only-export-components -- the re-light delay is exported beside the screen so tests and callers share one value (hot reload falls back to a full reload) */
import { useRouter, type ErrorComponentProps } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import ThemeInitializer from '@/components/ThemeInitializer';
import { EmptyPicture } from '@/components/pictures/LazyPictures';
import { useSettingsStore } from '@/stores/settings';
import '@/components/ui/empty.css';
import './error-screen.css';

/** How long the lamp is lit before the retry runs. */
export const RELIGHT_MS = 600;

export function ErrorScreen({ reset }: ErrorComponentProps) {
  const router = useRouter();
  const eink = useSettingsStore((s) => s.einkMode);
  const [lit, setLit] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    button.current?.focus();
    return () => window.clearTimeout(timer.current);
  }, []);

  const retry = () => {
    const go = () => {
      reset();
      void router.invalidate();
    };
    const still = eink || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (still) {
      go();
      return;
    }
    setLit(true);
    timer.current = window.setTimeout(go, RELIGHT_MS);
  };

  return (
    <>
      <ThemeInitializer />
      <main className="lh-error" data-testid="error-screen">
        <div className="es" role="alert">
          <div className="es-pic es-pic-clay lh-error-pic">
            <EmptyPicture scene={lit ? 'lightlit' : 'lightout'} />
          </div>
          <div className="es-text">
            <h1 className="es-title">That didn&rsquo;t load.</h1>
            <p className="es-body">Your edition is safe on this device.</p>
          </div>
          <div className="es-actions">
            <button ref={button} type="button" className="es-cta" onClick={retry} aria-busy={lit || undefined}>
              Try again
            </button>
          </div>
        </div>
      </main>
    </>
  );
}
