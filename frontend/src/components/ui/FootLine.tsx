/**
 * @file FootLine.tsx
 * @description The line at the foot of a surface: where you are. 36 px of small text: a position on the left, an optional progress in the middle (which takes the room left), a figure or a key hint on the right. Lists put their unread count and update time here, Today its section, page and section map, the reader its pages and minutes left.
 * Used by: the Today stage (EditionStrip), the article reader's footer.
 */
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import './foot-line.css';

interface FootLineProps {
  left?: ReactNode;
  /** Takes the room between the two ends (a progress line or Today's section map). */
  middle?: ReactNode;
  right?: ReactNode;
  className?: string;
  'data-testid'?: string;
  'aria-label'?: string;
}

export function FootLine({ left, middle, right, className, ...rest }: FootLineProps) {
  return (
    <div className={cn('lh-foot', className)} data-testid={rest['data-testid']} aria-label={rest['aria-label']} role={rest['aria-label'] ? 'group' : undefined}>
      {left != null ? <span className="lh-foot-left">{left}</span> : null}
      <span className="lh-foot-middle">{middle}</span>
      {right != null ? <span className="lh-foot-right">{right}</span> : null}
    </div>
  );
}
