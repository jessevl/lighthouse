/**
 * @file PillMenu.tsx
 * @description The small menu a player pill opens: a popover over the pill on a desktop (it opens upward from the band, closes on Esc or an outside press, focus goes back to the pill) and a bottom sheet on a phone. The panel inside is the caller's; `close` is handed to it so a choice can close the menu in one tap.
 * Used by: parts (the speed and sleep pills).
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import MobileSheet from '@frameer/components/ui/MobileSheet';
import { usePlayerStore } from '@/lib/player/store';

interface PillMenuProps {
  /** The pill: gets the props that open the menu. */
  trigger: (props: { ref: React.Ref<HTMLButtonElement>; onClick: () => void; 'aria-haspopup': 'dialog'; 'aria-expanded': boolean }) => ReactNode;
  title: string;
  children: (close: () => void) => ReactNode;
}

const GAP = 8;

export function PillMenu({ trigger, title, children }: PillMenuProps) {
  const [open, setOpen] = useState(false);
  const phone = usePlayerStore((s) => s.phone);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; bottom?: number; top?: number } | null>(null);

  const close = useCallback(() => setOpen(false), []);
  // Focus goes back to the pill when the menu closes (a phone sheet restores its own).
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !open) button.current?.focus({ preventScroll: true });
    wasOpen.current = open;
  }, [open]);

  useLayoutEffect(() => {
    if (!open || phone) return;
    const b = button.current?.getBoundingClientRect();
    const w = panel.current?.offsetWidth ?? 280;
    if (!b) return;
    const left = Math.max(GAP, Math.min(window.innerWidth - w - GAP, b.left + b.width / 2 - w / 2));
    setPos(b.top > window.innerHeight / 2 ? { left, bottom: window.innerHeight - b.top + GAP } : { left, top: b.bottom + GAP });
  }, [open, phone]);

  useEffect(() => {
    if (!open || phone) return;
    const away = (e: PointerEvent) => {
      const t = e.target as Node;
      if (panel.current?.contains(t) || button.current?.contains(t)) return;
      setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      e.preventDefault();
      close();
    };
    document.addEventListener('pointerdown', away, true);
    document.addEventListener('keydown', key, true);
    return () => {
      document.removeEventListener('pointerdown', away, true);
      document.removeEventListener('keydown', key, true);
    };
  }, [open, phone, close]);

  // The first choice (the ticked one, else the first) takes focus so the keys work at once.
  useEffect(() => {
    if (!open || phone) return;
    const root = panel.current;
    const target = root?.querySelector<HTMLElement>('[aria-checked="true"], [aria-pressed="true"]') ?? root?.querySelector<HTMLElement>('button');
    target?.focus({ preventScroll: true });
  }, [open, phone, pos !== null]); // eslint-disable-line react-hooks/exhaustive-deps -- placed once

  const onPanelKey = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const items = Array.from(panel.current?.querySelectorAll<HTMLElement>('button:not([disabled])') ?? []);
    const at = items.indexOf(document.activeElement as HTMLElement);
    if (at < 0) return;
    e.preventDefault();
    items[(at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
  };

  return (
    <>
      {trigger({ ref: button, onClick: () => setOpen((o) => !o), 'aria-haspopup': 'dialog', 'aria-expanded': open })}
      {open && phone ? (
        <MobileSheet isOpen onClose={close} title={title} maxHeight="80vh">
          <div className="lh-pmenu lh-pmenu-sheet" role="group" aria-label={title}>{children(close)}</div>
        </MobileSheet>
      ) : null}
      {open && !phone
        ? createPortal(
            <div ref={panel} className="lh-pmenu" role="dialog" aria-label={title} style={pos ?? { left: -9999, top: 0 }} onKeyDown={onPanelKey} data-testid="pill-menu">
              {children(close)}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
