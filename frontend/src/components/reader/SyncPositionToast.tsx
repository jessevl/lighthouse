/**
 * SyncPositionToast — "Continue from another device" notification
 *
 * A subtle, non-blocking toast similar to Kindle's Whispersync prompt.
 * Shows when the server has a further reading position from another device.
 * User can tap to jump or swipe/dismiss.
 */

import { useEffect, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { LineIcon } from '@/icons/LineIcon';
import type { ProgressPosition } from '@/hooks/useRemoteProgressSync';

interface SyncPositionToastProps {
  visible: boolean;
  position: ProgressPosition | null;
  onAccept: () => void;
  onDismiss: () => void;
  /** `bottom` (default) floats above the progress bar; `top` is a white pill under a floating toolbar. */
  placement?: 'bottom' | 'top';
  /** The whole sentence, for the top placement's Jump button to sit beside. Defaults to "Continue at <label>, where you left off on another device?". */
  message?: string;
  /** Handoff: with both labels the bottom toast says `message` and offers two buttons, [acceptLabel] and [dismissLabel]. */
  acceptLabel?: string;
  dismissLabel?: string;
  /** A picture for the bottom toast to show in place of its device icon (the EPUB reader's handoff moment, 56 by 40). */
  picture?: ReactNode;
}

export function SyncPositionToast({
  visible,
  position,
  onAccept,
  onDismiss,
  placement = 'bottom',
  message,
  acceptLabel,
  dismissLabel,
  picture,
}: SyncPositionToastProps) {
  // Animate in/out with a slight delay
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!visible) return;
    const timer = setTimeout(() => setShow(true), 100);
    return () => clearTimeout(timer);
  }, [visible]);
  // Leaving hides at once (adjusted during render rather than in an effect).
  if (!visible && show) setShow(false);

  if (!visible && !show) return null;

  if (placement === 'top') {
    return (
      <div
        role="status"
        data-testid="sync-position-toast"
        className={cn(
          'absolute left-1/2 top-[72px] z-50 -translate-x-1/2',
          'flex max-w-[calc(100%-24px)] items-center gap-2.5 py-1.5 pl-3.5 pr-1.5 rounded-full',
          'text-[13px] leading-snug shadow-lg shadow-black/30',
          'bg-[var(--sync-toast-bg,var(--color-surface-primary))] text-[var(--sync-toast-ink,var(--color-text-primary))]',
          'transition-opacity duration-[180ms] ease-out reader-overlay-surface',
          show ? 'opacity-100' : 'opacity-0',
        )}
      >
        <span>{message ?? `Continue at ${position?.label}, where you left off on another device?`}</span>
        <button
          type="button"
          onClick={onAccept}
          className="h-[30px] shrink-0 rounded-full bg-[var(--coral-strong)] px-3 text-[12.5px] font-semibold text-white"
        >
          Jump
        </button>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss"
          className="shrink-0 rounded-full px-2 py-1 text-[11px] text-[var(--color-text-tertiary)] hover:bg-[var(--color-surface-hover)]"
        >
          ✕
        </button>
      </div>
    );
  }

  if (message && acceptLabel && dismissLabel) {
    return (
      <div
        role="status"
        data-testid="handoff-toast"
        className={cn(
          'absolute bottom-20 left-1/2 -translate-x-1/2 z-50',
          'flex max-w-[calc(100%-24px)] items-center gap-2.5 py-1.5 pl-3.5 pr-1.5 rounded-full',
          'text-[13px] leading-snug',
          'bg-[var(--color-surface-primary)]/95 backdrop-blur-md',
          'border border-[var(--color-accent)]/30 shadow-lg shadow-black/20',
          'transition-opacity duration-[180ms] ease-out reader-overlay-surface',
          show ? 'opacity-100' : 'opacity-0',
        )}
      >
        {picture ? <span className="h-10 w-14 shrink-0" data-testid="toast-picture">{picture}</span> : <LineIcon name="device" size={14} className="text-[var(--color-accent)] flex-shrink-0" />}
        <span className="text-[var(--color-text-primary)]">{message}</span>
        <button
          type="button"
          onClick={onAccept}
          className="h-[30px] shrink-0 rounded-full bg-[var(--coral-strong)] px-3 text-[12.5px] font-semibold text-white"
        >
          {acceptLabel}
        </button>
        <button
          type="button"
          onClick={onDismiss}
          className="h-[30px] shrink-0 rounded-full px-2.5 text-[12.5px] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-hover)]"
        >
          {dismissLabel}
        </button>
      </div>
    );
  }

  return (
    <div
      className={cn(
        'absolute bottom-20 left-1/2 -translate-x-1/2 z-50',
        'flex items-center gap-2.5',
        'pl-3 pr-1.5 py-1.5 rounded-full',
        'bg-[var(--color-surface-primary)]/95 backdrop-blur-md',
        'border border-[var(--color-accent)]/30',
        'shadow-lg shadow-black/20',
        'transition-opacity duration-[180ms] ease-out',
        'reader-overlay-surface',
        show ? 'opacity-100' : 'opacity-0',
      )}
    >
      {picture ? <span className="h-10 w-14 shrink-0" data-testid="toast-picture">{picture}</span> : <LineIcon name="device" size={14} className="text-[var(--color-accent)] flex-shrink-0" />}
      <button
        onClick={onAccept}
        className={cn(
          'text-xs text-[var(--color-text-primary)]',
          'hover:text-[var(--color-accent)] transition-colors',
          'whitespace-nowrap',
        )}
      >
        Continue at {position?.label}
        <span className="ml-1 text-[var(--color-text-tertiary)]">from another device</span>
      </button>
      <button
        onClick={onDismiss}
        className={cn(
          'text-[10px] text-[var(--color-text-tertiary)]',
          'hover:text-[var(--color-text-secondary)]',
          'px-2 py-1 rounded-full',
          'hover:bg-[var(--color-surface-hover)] transition-colors',
        )}
      >
        ✕
      </button>
    </div>
  );
}
