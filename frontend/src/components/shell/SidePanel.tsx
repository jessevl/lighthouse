/**
 * @file SidePanel.tsx
 * @description The right-hand slot of the stage: a 340 px aside (about twice that for a story's discussion, `size: 'wide'`) that stays out of the way (renders nothing) until a feature fills it with `openSidePanel({ title, content })`: reading settings, the player's queue, a book's contents, a feed's details. The docked bar sits above it and the content scrolls under the bar.
 * It slides in from the right edge like the floating pane (12 px and a fade on the spring), and out again when it closes; switching to another panel slides the new one in. E-ink and reduced motion show and hide it at once.
 * Used by: DesktopShell.
 */
import { useEffect, useRef, useState } from 'react';
import { sidePanelDocks } from '@/lib/stage-layout';
import { useShellStore, type SidePanelContent } from '@/stores/shell';
import { useStageLayout } from './useStageLayout';

/** How long the slide out takes (shell.css `lh-side-out`). */
const LEAVE_MS = 220;

function motionOff(): boolean {
  if (typeof document === 'undefined') return true;
  return document.documentElement.classList.contains('theme-eink') || !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

export function SidePanel() {
  const panel = useShellStore((s) => s.sidePanel);
  const closeSidePanel = useShellStore((s) => s.closeSidePanel);
  const floating = !sidePanelDocks(useStageLayout());
  const ref = useRef<HTMLElement>(null);
  const open = !!panel;
  // The panel on show: the open one, or the one that just closed while it slides out.
  const [shown, setShown] = useState<SidePanelContent | null>(panel);
  const leaving = !panel && !!shown;

  useEffect(() => {
    if (panel) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the slide-out is a timed state machine: showing, then leaving after LEAVE_MS
      setShown(panel);
      return;
    }
    if (!shown) return;
    if (motionOff()) {
      setShown(null);
      return;
    }
    const timer = window.setTimeout(() => setShown(null), LEAVE_MS);
    return () => window.clearTimeout(timer);
    // `shown` is what slides out; only a change of the open panel starts or stops that.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- see above: `shown` is deliberately not a dependency
  }, [panel]);

  // A floating card closes on Esc and on a press outside it (capture, so nothing underneath also reacts to that Esc).
  useEffect(() => {
    if (!open || !floating) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // A menu opened over the card takes this Esc first; the next one closes the card.
      if (document.querySelector('[data-menu-panel]')) return;
      event.stopPropagation();
      closeSidePanel();
    };
    const onDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (!target || ref.current?.contains(target)) return;
      // The bar's toggle owns its own press, or it would close and reopen the card.
      if (target.closest('.lh-dock')) return;
      // A menu the card opened is drawn outside it (a portal): a press on it belongs to the card. Closing here would
      // take the menu away mid-press and let the click land on whatever lies underneath.
      if (target.closest('[data-menu-panel]')) return;
      closeSidePanel();
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onDown, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('pointerdown', onDown, true);
    };
  }, [open, floating, closeSidePanel]);

  const current = panel ?? shown;
  if (!current) return null;
  return (
    <aside
      // A different panel is a new aside, so it slides in rather than swapping in place.
      key={current.id ?? current.title}
      ref={ref}
      aria-label={current.title}
      role={floating ? 'dialog' : undefined}
      className="lh-side-panel"
      data-size={current.size}
      data-leaving={leaving ? 'true' : undefined}
      inert={leaving || undefined}
      data-testid={leaving ? 'side-panel-leaving' : 'side-panel'}
    >
      <div className="lh-side-panel-body">{current.content}</div>
    </aside>
  );
}
