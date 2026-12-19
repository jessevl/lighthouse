/**
 * @file useEditionKeys.ts
 * @description How you move through Today: ←/→, Space and ⇧Space turn pages; [ and ] move between sections; Home and End go to the cover and the last page; 1-9 open the stories on the page (the badges show after a key press and hide on pointer use); a click on the outer fifth turns when it lands outside a story's open target.
 * Active only while Today is on screen with no story, menu or dialog open. Turning never marks anything read.
 * Used by: EditionView.
 */
import { useCallback, useEffect, type MouseEvent as ReactMouseEvent } from 'react';
import { useEditionStore } from '@/stores/edition';

interface EditionKeysOptions {
  /** Today is shown, no story is open. */
  enabled: boolean;
  onOpenStory: (id: string) => void;
  /** The 1-9 badges: true after a key press, false on pointer use. */
  onShowNumbers: (show: boolean) => void;
}

const typing = (target: EventTarget | null) => {
  const el = target as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
};

/** A menu, sheet or dialog is open over the page. */
const covered = () => !!document.querySelector('[data-menu-panel], [role="dialog"]');

/** The section to move to from the current page: the cover, each section that has pages, then the end. */
export function sectionStep(from: 'cover' | 'end' | string, ids: string[], delta: -1 | 1): string | null {
  const places = ['cover', ...ids];
  const at = from === 'end' ? places.length : places.indexOf(from);
  const next = at + delta;
  if (next < 0 || next >= places.length) return null;
  return places[next];
}

export function useEditionKeys({ enabled, onOpenStory, onShowNumbers }: EditionKeysOptions) {
  const turnBy = useEditionStore((s) => s.turnBy);

  useEffect(() => {
    if (!enabled) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || typing(event.target) || covered()) return;
      const store = useEditionStore.getState();
      const { key } = event;
      let handled = true;
      if (key === 'ArrowRight' || (key === ' ' && !event.shiftKey)) store.turnBy(1);
      else if (key === 'ArrowLeft' || (key === ' ' && event.shiftKey)) store.turnBy(-1);
      else if (key === 'Home') store.home();
      else if (key === 'End') store.end();
      else if (key === '[' || key === ']') {
        const here = store.pages[store.page];
        const from = !here || here.kind === 'cover' ? 'cover' : here.kind === 'end' ? 'end' : (here.sectionId ?? 'cover');
        const target = sectionStep(from, store.sections.filter((s) => s.pages > 0).map((s) => s.id), key === ']' ? 1 : -1);
        if (target === 'cover') store.home();
        else if (target) store.jumpSection(target);
      } else if (/^[1-9]$/.test(key) && !event.shiftKey) {
        const here = store.pages[store.page];
        const slot = here?.slots.find((s) => s.n === Number(key) && s.storyId !== null);
        if (slot && slot.storyId !== null) onOpenStory(slot.storyId);
      } else handled = false;
      if (handled) {
        event.preventDefault();
        onShowNumbers(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled, onOpenStory, onShowNumbers]);

  // Pointer use hides the badges again.
  useEffect(() => {
    if (!enabled) return;
    const hide = () => onShowNumbers(false);
    const move = (event: MouseEvent) => {
      if (event.movementX !== 0 || event.movementY !== 0) hide();
    };
    window.addEventListener('pointerdown', hide, true);
    window.addEventListener('mousemove', move, true);
    return () => {
      window.removeEventListener('pointerdown', hide, true);
      window.removeEventListener('mousemove', move, true);
    };
  }, [enabled, onShowNumbers]);

  // Swipes and sideways scrolls follow the gesture: useEditionDrag.

  /** A click on the outer fifth turns, unless it landed on something that opens a story or a link. */
  return useCallback(
    (event: ReactMouseEvent<HTMLElement>) => {
      if (!enabled || event.defaultPrevented) return;
      if ((event.target as HTMLElement).closest('button, a, input, [data-open], [role="button"]')) return;
      const rect = event.currentTarget.getBoundingClientRect();
      const x = (event.clientX - rect.left) / Math.max(1, rect.width);
      if (x < 0.2) turnBy(-1);
      else if (x > 0.8) turnBy(1);
    },
    [enabled, turnBy],
  );
}
