/**
 * @file LighthouseMark.tsx
 * @description The Lighthouse mark: a tower for the card, painted in two bands with a lamp at the top (Frameer's suiteMark), with fanned sheets behind it in the glass drawing. From 48 px (and always for `noBackdrop`, the sign-in) it is the glass card; smaller it is the flat white card with a coral edge; `mono` is the outline. Under `html.theme-eink` it always shows the mono drawing (CSS toggles it, so there is no theme state here).
 * The light: the lamp is the moving part. `idle` is still; hover or focus makes it glow; `syncing` (also `refreshing`) breathes it; `sweep` flashes it once over 900 ms; `off` darkens it with a 1.2 s fade and quiets the mark. `pull` (a 0 to 1 scale factor, for pull to refresh) swells the lamp with the gesture. mark.css draws no motion under e-ink and reduced motion; `off` is still drawn.
 * Used by: the rail, the phone header, the sync pill, sign-in, the end page, the empty state, the icon gallery, pull to refresh.
 */
import { useId, useMemo, type CSSProperties } from 'react';
import { suiteMarkSvg, suiteVariantForSize } from '@frameer/icons/suiteMark';
import { cn } from '@frameer/lib/design-system';
import './mark.css';

export type BeamState = 'idle' | 'sweep' | 'syncing' | 'off';
export type MarkVariant = 'default' | 'inverted' | 'mono' | 'noBackdrop';

export interface LighthouseMarkProps {
  size: number;
  variant?: MarkVariant;
  /** The light: idle (default), sweep, syncing or off. The pull-to-refresh indicator sets it by hand. */
  state?: BeamState;
  /** Same as `state="syncing"` (kept for older callers); `state` wins when both are given. */
  refreshing?: boolean;
  /** How far the lamp swells with a pull, from 0 to 1 (pull to refresh). Overrides the animations. */
  pull?: number;
  className?: string;
}

const tag = (svg: string, cls: string) => svg.replace(' role="img" aria-label="Lighthouse"', ' aria-hidden="true"').replace(' class="sm ', ` class="${cls} sm `);
const mono = (svg: string) => svg.replaceAll('#111111', 'currentColor');

export function LighthouseMark({ size, variant = 'default', state, refreshing = false, pull, className }: LighthouseMarkProps) {
  const prefix = `lh${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const html = useMemo(() => {
    const monoSvg = tag(mono(suiteMarkSvg('lighthouse', 'mono', `${prefix}m`, { size })), 'lh-mono');
    if (variant === 'mono') return monoSvg.replace('class="lh-mono', 'class="lh-mono lh-always');
    const colour = suiteMarkSvg('lighthouse', variant === 'noBackdrop' ? 'full' : suiteVariantForSize(size), prefix, { size });
    return tag(colour, 'lh-color') + monoSvg;
  }, [variant, prefix, size]);
  const beam: BeamState = state ?? (refreshing ? 'syncing' : 'idle');
  return (
    <span
      role="img"
      aria-label="Lighthouse"
      className={cn('lh-mark', className)}
      data-state={beam !== 'idle' ? beam : undefined}
      data-syncing={beam === 'syncing' ? 'true' : undefined}
      data-pull={pull !== undefined ? 'true' : undefined}
      style={{ width: size, height: size, ...(pull !== undefined ? ({ '--lh-pull': 1 + Math.max(0, Math.min(1, pull)) * 0.9 } as CSSProperties) : null) }}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
