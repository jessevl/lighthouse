/**
 * ReaderNavButtons — Shared navigation arrows for page-based readers
 *
 * Positioned at vertical center of the parent container.
 * Shown on all screen sizes when the controls overlay is visible.
 */

import type { CSSProperties } from 'react';
import { cn } from '@/lib/utils';
import { LineIcon } from '@/icons/LineIcon';

interface ReaderNavButtonsProps {
  onPrev: () => void;
  onNext: () => void;
  canGoPrev: boolean;
  canGoNext: boolean;
  className?: string;
  /** When false the buttons become invisible and non-interactive (auto-hide) */
  visible?: boolean;
  einkMode?: boolean;
  /** 'edge' is the full view's pair; 'margin' is the book's small pair that fits the side margin (32 px, 8 px in); the default is a larger pair. */
  variant?: 'default' | 'edge' | 'margin';
}

const DEFAULT_CLASSES = [
  'p-3 rounded-full transition-colors',
  'bg-[var(--color-surface-primary)]',
  'border border-[var(--color-border-default)]',
  'shadow-lg',
  'hover:bg-[var(--color-surface-hover)]',
  'disabled:opacity-30 disabled:cursor-not-allowed',
  'text-[var(--color-text-secondary)]',
  'flex',
  'reader-overlay-surface',
].join(' ');

const EDGE_CLASSES = [
  'grid h-[38px] w-[38px] place-items-center rounded-full transition-colors',
  'bg-[var(--paper)] border border-[var(--line)] text-[var(--ink-3)]',
  'hover:text-[var(--ink)] hover:border-[var(--line-2)]',
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--coral-line)]',
  'disabled:opacity-30 disabled:cursor-not-allowed',
  'reader-overlay-surface',
].join(' ');

const MARGIN_CLASSES = [
  'grid h-8 w-8 place-items-center rounded-full transition-colors',
  'bg-[var(--paper)] border border-[var(--line)] text-[var(--ink-3)]',
  'hover:text-[var(--ink)] hover:border-[var(--line-2)]',
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--coral-line)]',
  'disabled:opacity-30 disabled:cursor-not-allowed',
  'reader-overlay-surface',
].join(' ');

export function ReaderNavButtons({
  onPrev,
  onNext,
  canGoPrev,
  canGoNext,
  className,
  visible = true,
  einkMode = false,
  variant = 'default',
}: ReaderNavButtonsProps) {
  const edge = variant === 'edge' || variant === 'margin';
  const small = variant === 'margin';
  const visibilityStyle: CSSProperties = {
    opacity: visible ? 1 : 0,
    pointerEvents: visible ? 'auto' : 'none',
    transition: einkMode ? 'none' : 'opacity var(--lh-fade)',
  };
  return (
    <>
      <button
        onClick={onPrev}
        aria-label={edge ? 'Previous page' : undefined}
        disabled={!canGoPrev}
        style={visibilityStyle}
        className={cn(
          'absolute top-1/2 -translate-y-1/2',
          small ? 'left-2' : edge ? 'left-[14px]' : 'left-4',
          small ? MARGIN_CLASSES : edge ? EDGE_CLASSES : DEFAULT_CLASSES,
          className,
        )}
      >
        <LineIcon name="back" size={small ? 16 : edge ? 18 : 24} />
      </button>

      <button
        onClick={onNext}
        aria-label={edge ? 'Next page' : undefined}
        disabled={!canGoNext}
        style={visibilityStyle}
        className={cn(
          'absolute top-1/2 -translate-y-1/2',
          small ? 'right-2' : edge ? 'right-[14px]' : 'right-4',
          small ? MARGIN_CLASSES : edge ? EDGE_CLASSES : DEFAULT_CLASSES,
          className,
        )}
      >
        <LineIcon name="chevright" size={small ? 16 : edge ? 18 : 24} />
      </button>
    </>
  );
}
