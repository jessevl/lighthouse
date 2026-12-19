/**
 * ViewTransition Component
 * When the view changes (transitionKey), the new content is drawn at once and fades in over `duration`; it never holds the old
 * content back, so the answer to a press is on the screen in the same frame (docs/architecture.md, "Performance rules").
 * The fade is a Web Animations API call on the wrapper: no state, no extra render, and nothing to clean up.
 * E-ink and reduced motion skip it.
 */

import { useLayoutEffect, useRef } from 'react';
import { cn } from '@/lib/utils';

interface ViewTransitionProps {
  /** Key that triggers a transition when it changes */
  transitionKey: string;
  /** The content to render */
  children: React.ReactNode;
  /** Additional className for the wrapper */
  className?: string;
  /** Duration in ms (default: 160) */
  duration?: number;
}

const still = (): boolean =>
  document.documentElement.classList.contains('theme-eink') ||
  (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

export function ViewTransition({ transitionKey, children, className, duration = 160 }: ViewTransitionProps) {
  const ref = useRef<HTMLDivElement>(null);
  const prevKey = useRef(transitionKey);

  useLayoutEffect(() => {
    if (prevKey.current === transitionKey) return;
    prevKey.current = transitionKey;
    const el = ref.current;
    if (!el || still() || typeof el.animate !== 'function') return;
    // Starts at 0.4, not 0: the new view is readable in the first frame.
    el.animate([{ opacity: 0.4 }, { opacity: 1 }], { duration, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
  }, [transitionKey, duration]);

  return (
    <div ref={ref} className={cn('w-full h-full', className)}>
      {children}
    </div>
  );
}
