/**
 * @file ToastHost.tsx
 * @description Shows the toasts of stores/toasts as a dark pill: a message and an Undo. The timer stops while the pointer or focus is on the toast, so Undo is never taken away from under a hand. White with a black outline under e-ink.
 * Used by: routes/__root.tsx (mounted once).
 */
import { useLayoutEffect, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { createPausableTimer, type PausableTimer } from '@frameer/lib/pausableTimer';
import { useToastsStore, type Toast } from '@/stores/toasts';
import './menus.css';

function ToastView({ toast }: { toast: Toast }) {
  const dismiss = useToastsStore((s) => s.dismiss);
  const timer = useRef<PausableTimer | null>(null);

  useEffect(() => {
    timer.current = createPausableTimer(toast.durationMs, () => dismiss(toast.id));
    return () => timer.current?.cancel();
  }, [toast.id, toast.durationMs, dismiss]);

  return (
    <div
      className="lh-toast"
      role="status"
      data-testid="toast"
      onPointerEnter={() => timer.current?.pause()}
      onPointerLeave={() => timer.current?.resume()}
      onFocus={() => timer.current?.pause()}
      onBlur={() => timer.current?.resume()}
    >
      <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" className="lh-toast-tick">
        <path d="M6.6 12.4l2.6 2.6 5.4-5.8M12 15l.2.1 5.4-5.9" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span className="lh-toast-msg">{toast.message}</span>
      {toast.actionLabel ? (
        <button
          type="button"
          className="lh-toast-act"
          onClick={() => {
            toast.onAction?.();
            dismiss(toast.id);
          }}
        >
          {toast.actionLabel}
        </button>
      ) : null}
    </div>
  );
}

/** The bars along the bottom edge a toast must not cover: the phone's tab bar and the reader's foot line. */
const BOTTOM_BARS = '[data-testid="phone-tabs"], [data-testid="reader-foot"]';

/** How far above the window's bottom edge the toasts sit: clear of any bottom bar on screen, or null for the stylesheet's default. */
function liftAboveBars(): number | null {
  let lift = 0;
  document.querySelectorAll(BOTTOM_BARS).forEach((el) => {
    const r = el.getBoundingClientRect();
    if (r.height > 0 && r.bottom > window.innerHeight - 40) lift = Math.max(lift, window.innerHeight - r.top + 12);
  });
  return lift > 0 ? Math.round(lift) : null;
}

export function ToastHost() {
  const toasts = useToastsStore((s) => s.toasts);
  const [lift, setLift] = useState<number | null>(null);
  const shown = toasts.length > 0;
  useLayoutEffect(() => {
    if (!shown) return;
    // The bar under a toast can appear after it (a story opens, the phone's tabs return), so look again while it is up.
    const measure = () => setLift(liftAboveBars());
    measure();
    const timer = setInterval(measure, 250);
    return () => clearInterval(timer);
  }, [shown]);
  if (toasts.length === 0 || typeof document === 'undefined') return null;
  return createPortal(
    <div className="lh-toasts" style={lift ? { bottom: lift } : undefined}>
      {toasts.map((toast) => (
        <ToastView key={toast.id} toast={toast} />
      ))}
    </div>,
    document.body,
  );
}
