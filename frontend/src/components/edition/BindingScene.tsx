/**
 * @file BindingScene.tsx
 * @description What the page box shows while Today binds: the bundle forming, centred, under "Binding this morning's edition…". The edition's kind sets the bundle (a thin evening one, a thick weekend one with two bands). A bind that is over within 400 ms shows nothing at all, so a quick bind does not flash a picture; the bar says what is happening meanwhile. E-ink and reduced motion draw the tied bundle at once.
 *
 * Used by: EditionView.
 */
/* eslint-disable react-refresh/only-export-components -- the delay constant, text table and useAfter hook are shared with the other bindings and tests, which import them from here (hot reload falls back to a full reload) */
import { useEffect, useState } from 'react';
import { BundlePicture } from '@/components/pictures/LazyPictures';
import type { EditionKind } from '@/lib/edition/types';

/** The picture waits this long into a bind before it shows. */
export const BINDING_SHOW_AFTER_MS = 400;

/** The words under the picture, per kind. */
export const BINDING_TEXT: Readonly<Record<EditionKind, string>> = {
  morning: "Binding this morning's edition…",
  evening: "Binding this evening's edition…",
  weekend: 'Binding the weekend edition…',
};

/** True once the component has been mounted for `ms`. */
export function useAfter(ms: number): boolean {
  const [late, setLate] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), ms);
    return () => clearTimeout(timer);
  }, [ms]);
  return late;
}

export function BindingScene({ kind }: { kind: EditionKind }) {
  const show = useAfter(BINDING_SHOW_AFTER_MS);
  return (
    <div className="ed-binding" data-testid="edition-binding" role="status" aria-label="Binding today's edition">
      {show && (
        <div className="ed-binding-scene" data-kind={kind}>
          <span className="ed-binding-pic">
            <BundlePicture kind={kind} />
          </span>
          <p className="ed-binding-text">{BINDING_TEXT[kind]}</p>
        </div>
      )}
    </div>
  );
}
