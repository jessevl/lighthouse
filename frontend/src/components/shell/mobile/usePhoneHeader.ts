/**
 * @file usePhoneHeader.ts
 * @description How a section view that owns its screen (Listen, Watch) talks to the phone header: it names the screen, its subtitle, a back button and its tools, and PhoneShell draws them in its one header (the mark row, the large title that collapses on scroll). The view never draws a header of its own.
 * The contract, for Listen and Watch alike:
 *  - call `usePhoneHeader(config, enabled)` from the view, with `enabled` = `usePhoneShell()`; the config is applied while the view is mounted and cleared when it unmounts;
 *  - make the view's root the phone scroller: `className="lh-media-phone content-below-header content-above-navbar"` and `data-phone-scroll` (media-views.css), so the content starts under the large title, clears the tab bar and capsule, and drives the collapse;
 *  - put the segmented row (`PhoneSegments`) at the top of that scroller;
 *  - with `compact: true` (a page with its own heading), add `data-compact="true"` on the scroller: it pads by the header row only.
 * `actions` is read when the other fields change, or when `actionsKey` does: give a key when the tools change on their own.
 * Used by: components/listen/ViewFrame (and Watch, to mirror), components/edition/EditionView (Today: compact, the section pill as its tool).
 */
import { useLayoutEffect, useRef } from 'react';
import { usePhoneStore, type PhoneHeaderConfig } from './phoneStore';

export function usePhoneHeader(config: PhoneHeaderConfig & { actionsKey?: string }, enabled = true): void {
  const owner = useRef<symbol>(Symbol('phone-header'));
  const latest = useRef(config);
  useLayoutEffect(() => {
    latest.current = config;
  });
  const key = [config.title ?? '', config.subtitle ?? '', config.onBack ? 'back' : '', config.backLabel ?? '', config.compact ? 'compact' : '', config.actions ? 'tools' : '', config.actionsKey ?? ''].join('|');

  useLayoutEffect(() => {
    if (!enabled) return;
    const { actionsKey: _key, ...rest } = latest.current;
    void _key;
    usePhoneStore.getState().setHeader({
      ...rest,
      // The newest handler, whatever render it came from.
      onBack: rest.onBack ? () => latest.current.onBack?.() : undefined,
      owner: owner.current,
    });
  }, [key, enabled]);

  // Cleared on unmount, unless another view has taken the header since.
  useLayoutEffect(() => {
    if (!enabled) return;
    const mine = owner.current;
    return () => {
      if (usePhoneStore.getState().header?.owner === mine) usePhoneStore.getState().setHeader(null);
    };
  }, [enabled]);
}
