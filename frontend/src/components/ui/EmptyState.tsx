/**
 * @file EmptyState.tsx
 * @description The one empty state. A card with a 96 px picture floating over a breathing shadow,
 * one accent making its gesture, a short title, one sentence and at most two buttons. `size="compact"` is the row form for a pane, column or panel.
 * Pictures are inline SVG; gradient ids are per instance (useId) so several can live on a page. Colours come from empty.css, so nothing here is a hex.
 * Motion plays three cycles and rests; hover or focus after the rest replays it. E-ink and reduced motion are handled in CSS.
 * Caught up draws the Lighthouse mark instead of a card, and its light sweeps across once, the first time a session reaches zero unread (Delight vignette 1); e-ink and reduced motion show the still mark.
 * A `scene` swaps all of that for a clay object: the object fills a 168x120 slot (88x64 compact) with its own shadow, no accent and no beam; the 14 s rest and the e-ink rules live in LhClay. Without a scene the SVG picture above stays.
 * Used by: EntryList, BooksView, SearchModal, TTSMiniPlayer, CommentsPanel.
 */
import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { LighthouseMark } from '@/components/brand/LighthouseMark';
import { EmptyPicture } from '@/components/pictures/LazyPictures';
import type { EmptyScene } from '@/lib/pictures/emptyScenes';
import './empty.css';

/** The beam plays once per session: the first caught-up state to mount takes it. */
let beamPlayed = false;

export type EmptyKind =
  | 'caughtUp'
  | 'readLater'
  | 'follow'
  | 'library'
  | 'search'
  | 'offline'
  | 'feed'
  | 'discussion'
  | 'queue'
  | 'highlights';

export type EmptySize = 'full' | 'compact';

const COMPACT_KINDS: ReadonlySet<EmptyKind> = new Set(['feed', 'discussion', 'queue', 'highlights']);

/** How long the picture rests before hover or focus replays its motion (three cycles of 4.8 s, rounded down). */
const REST_AFTER_MS = 14000;

type Hue = 'coral' | 'amber' | 'blue' | 'purple' | 'teal' | 'gray' | 'slate';

interface ArtProps {
  /** Per-instance id prefix for gradients. */
  p: string;
}

/** The pale-to-hue gradients and the top highlight a picture's shapes refer to. */
function Defs({ p, hues }: ArtProps & { hues: Hue[] }) {
  return (
    <defs>
      <linearGradient id={`${p}-hl`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="white" stopOpacity=".62" />
        <stop offset=".5" stopColor="white" stopOpacity="0" />
      </linearGradient>
      {hues.map((h) => (
        <linearGradient key={h} id={`${p}-${h}`} x1="0" y1="0" x2=".4" y2="1">
          <stop offset="0" style={{ stopColor: `var(--es-${h}-a)` }} />
          <stop offset="1" style={{ stopColor: `var(--es-${h}-b)` }} />
        </linearGradient>
      ))}
    </defs>
  );
}

const LIGHT = 'var(--es-light)';
const HL = 'es-hl';

const FLAG = 'M34 12h32a7 7 0 0 1 7 7v67L50 71 27 86V19a7 7 0 0 1 7-7Z';
const CLOUD = 'M28 72a15 15 0 0 1-2.2-29.8A22 22 0 0 1 68 36a17 17 0 0 1 2 36Z';
function Art({ kind, p }: { kind: EmptyKind } & ArtProps) {
  const g = (h: Hue) => `url(#${p}-${h})`;
  const hl = `url(#${p}-hl)`;
  switch (kind) {
    case 'caughtUp':
      return (
        <>
          <Defs p={p} hues={['coral']} />
          <rect x="30" y="12" width="46" height="62" rx="10" transform="rotate(8 53 43)" fill="var(--es-back-coral)" fillOpacity=".85" stroke="white" strokeOpacity=".8" strokeWidth="1.2" />
          <rect x="18" y="20" width="46" height="62" rx="10" fill={g('coral')} />
          <rect className={HL} x="18" y="20" width="46" height="62" rx="10" fill={hl} />
          <rect className={HL} x="18.6" y="20.6" width="44.8" height="60.8" rx="9.4" fill="none" stroke="white" strokeOpacity=".7" strokeWidth="1.2" />
          <rect x="25" y="29" width="32" height="6.4" rx="3.2" fill={LIGHT} />
          <rect x="41" y="41" width="16" height="19" rx="4" fill={LIGHT} fillOpacity=".9" />
          <rect x="25" y="41.4" width="11" height="4" rx="2" fill={LIGHT} fillOpacity=".75" />
          <rect x="25" y="49.4" width="9" height="4" rx="2" fill={LIGHT} fillOpacity=".75" />
          <rect x="25" y="67" width="32" height="4" rx="2" fill={LIGHT} fillOpacity=".75" />
        </>
      );
    case 'readLater':
      return (
        <>
          <Defs p={p} hues={['blue']} />
          <rect x="16" y="22" width="52" height="62" rx="10" transform="rotate(-7 42 53)" fill="var(--es-back-blue)" fillOpacity=".9" stroke="white" strokeOpacity=".8" strokeWidth="1.2" />
          <path d={FLAG} fill={g('blue')} />
          <path className={HL} d={FLAG} fill={hl} />
          <path className={HL} d="M34 12.6h32a6.4 6.4 0 0 1 6.4 6.4v65.9L50 70.3 27.6 84.9V19a6.4 6.4 0 0 1 6.4-6.4Z" fill="none" stroke="white" strokeOpacity=".7" strokeWidth="1.2" />
          <rect x="37" y="24" width="26" height="5" rx="2.5" fill={LIGHT} />
          <rect x="37" y="34" width="18" height="4" rx="2" fill={LIGHT} fillOpacity=".75" />
        </>
      );
    case 'follow':
      return (
        <>
          <Defs p={p} hues={['coral']} />
          <rect x="16" y="16" width="64" height="64" rx="17" fill={g('coral')} />
          <rect className={HL} x="16" y="16" width="64" height="64" rx="17" fill={hl} />
          <rect className={HL} x="16.6" y="16.6" width="62.8" height="62.8" rx="16.4" fill="none" stroke="white" strokeOpacity=".7" strokeWidth="1.2" />
          <circle cx="34" cy="62" r="6" fill={LIGHT} />
          <path className="es-ln" d="M30 45a21 21 0 0 1 21 21M30 30a36 36 0 0 1 36 36" fill="none" stroke={LIGHT} strokeWidth="7" strokeLinecap="round" />
        </>
      );
    case 'library':
    case 'highlights':
      return (
        <>
          <Defs p={p} hues={['teal']} />
          <rect x="16" y="26" width="18" height="58" rx="5" fill={g('teal')} />
          <rect className={HL} x="16" y="26" width="18" height="58" rx="5" fill={hl} />
          <rect x="38" y="18" width="20" height="66" rx="5" fill="var(--es-back-teal)" stroke="white" strokeOpacity=".8" strokeWidth="1.2" />
          <g transform="rotate(14 72 84)">
            <rect x="62" y="24" width="18" height="60" rx="5" fill={g('teal')} />
            <rect className={HL} x="62" y="24" width="18" height="60" rx="5" fill={hl} />
          </g>
          <rect x="20" y="36" width="10" height="4" rx="2" fill={LIGHT} />
          <rect x="20" y="72" width="10" height="4" rx="2" fill={LIGHT} fillOpacity=".8" />
          <rect x="42" y="28" width="12" height="6" rx="2" fill="var(--es-teal-b)" fillOpacity=".55" />
          <rect x="42" y="72" width="12" height="4" rx="2" fill="var(--es-teal-b)" fillOpacity=".4" />
        </>
      );
    case 'search':
      return (
        <>
          <Defs p={p} hues={['gray']} />
          <rect x="58" y="56" width="14" height="32" rx="7" transform="rotate(-45 65 72)" fill={g('gray')} />
          <circle cx="42" cy="42" r="26" fill={g('gray')} />
          <circle className={HL} cx="42" cy="42" r="26" fill={hl} />
          <circle cx="42" cy="42" r="18" fill="var(--paper)" fillOpacity=".72" stroke="white" strokeWidth="1.2" />
          <path className="es-ln es-hl" d="M32 36a12 12 0 0 1 10-7" fill="none" stroke="white" strokeWidth="3" strokeLinecap="round" />
        </>
      );
    case 'offline':
      return (
        <>
          <Defs p={p} hues={['slate']} />
          <path d={CLOUD} fill={g('slate')} />
          <path className={HL} d={CLOUD} fill={hl} />
          <path className={HL} d="M28 71.4a14.4 14.4 0 0 1-2.1-28.6A21.4 21.4 0 0 1 67.4 36.6a16.4 16.4 0 0 1 2.6 34.8Z" fill="none" stroke="white" strokeOpacity=".75" strokeWidth="1.2" />
          <path className="es-ln" d="M38 56h20" stroke="white" strokeWidth="5" strokeLinecap="round" />
        </>
      );
    case 'feed':
      return (
        <>
          <Defs p={p} hues={['coral']} />
          <rect x="18" y="20" width="46" height="62" rx="10" fill={g('coral')} />
          <rect className={HL} x="18" y="20" width="46" height="62" rx="10" fill={hl} />
          <rect x="25" y="29" width="32" height="6.4" rx="3.2" fill={LIGHT} />
          <rect x="41" y="41" width="16" height="19" rx="4" fill={LIGHT} fillOpacity=".9" />
          <rect x="25" y="67" width="32" height="4" rx="2" fill={LIGHT} fillOpacity=".75" />
        </>
      );
    case 'discussion':
      return (
        <>
          <Defs p={p} hues={['blue']} />
          <rect x="14" y="20" width="44" height="34" rx="9" fill={g('blue')} />
          <rect className={HL} x="14" y="20" width="44" height="34" rx="9" fill={hl} />
          <rect x="38" y="44" width="44" height="32" rx="9" fill="var(--es-back-blue)" stroke="white" strokeWidth="1.2" />
        </>
      );
    case 'queue':
      return (
        <>
          <Defs p={p} hues={['gray']} />
          <rect x="16" y="22" width="64" height="12" rx="6" fill={g('gray')} />
          <rect x="16" y="42" width="48" height="12" rx="6" fill="var(--es-back-gray)" />
          <rect x="16" y="62" width="30" height="12" rx="6" fill="var(--es-back-gray)" />
        </>
      );
  }
}

/** The one small gesture beside the picture. */
function Accent({ kind }: { kind: EmptyKind }) {
  switch (kind) {
    case 'caughtUp':
      return (
        <>
          <circle cx="12" cy="12" r="9" fill="var(--hue-green-stroke)" />
          <path className="es-tick es-ln" d="M8 12.5l2.6 2.6L16.2 9.5" fill="none" stroke="white" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </>
      );
    case 'readLater':
      return (
        <g stroke="var(--hue-blue-stroke)" strokeWidth="2.2" strokeLinecap="round" fill="none">
          <path className="es-s1 es-ln" d="M4 12h6" />
          <path className="es-s2 es-ln" d="M6 8h3" />
          <path className="es-s3 es-ln" d="M6 16h3" />
        </g>
      );
    case 'follow':
      return (
        <g fill="none" stroke="var(--coral)" strokeWidth="2" strokeLinecap="round">
          <path className="es-a1 es-ln" d="M6 15a3 3 0 0 1 3 3" />
          <path className="es-a2 es-ln" d="M6 10.5a7.5 7.5 0 0 1 7.5 7.5" />
          <path className="es-a3 es-ln" d="M6 6a12 12 0 0 1 12 12" />
        </g>
      );
    case 'library':
      return (
        <g className="es-up" fill="none" stroke="var(--hue-teal-ink)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path className="es-ln" d="M12 18V7M7.5 11.5 12 7l4.5 4.5" />
        </g>
      );
    case 'search':
      return (
        <g className="es-lens" fill="none" stroke="var(--ink-2)" strokeWidth="2.2" strokeLinecap="round">
          <circle className="es-ln" cx="10.5" cy="10.5" r="6" />
          <path className="es-ln" d="M19.5 19.5l-4.4-4.4" />
        </g>
      );
    case 'offline':
      return (
        <g fill="var(--ink-2)" fontWeight="700">
          <text className="es-zz" x="6" y="16" fontSize="10">z</text>
          <text className="es-zz2" x="13" y="10" fontSize="8">z</text>
        </g>
      );
    default:
      return null;
  }
}

/** A pill button for the `actions` slot: `primary` is the coral call to action, otherwise the quiet one. */
export function EmptyButton({
  primary,
  className = '',
  type = 'button',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { primary?: boolean }) {
  return <button type={type} className={`${primary ? 'es-cta' : 'es-sec'} ${className}`} {...rest} />;
}

export interface EmptyStateProps {
  kind: EmptyKind;
  title: string;
  /** The one sentence. */
  children?: ReactNode;
  /** At most two buttons; build them with EmptyButton. */
  actions?: ReactNode;
  /** Defaults to compact for feed, discussion, queue and highlights, otherwise full. */
  size?: EmptySize;
  /** A clay object instead of the SVG picture. */
  scene?: EmptyScene;
  testId?: string;
  className?: string;
}

export function EmptyState({ kind, title, children, actions, size, scene, testId, className = '' }: EmptyStateProps) {
  const p = `es${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const resolved: EmptySize = size ?? (COMPACT_KINDS.has(kind) ? 'compact' : 'full');
  const compact = resolved === 'compact';
  const hasAccent = !compact;
  const mark = kind === 'caughtUp' && !compact && !scene;
  const [beam] = useState(() => mark && !beamPlayed);
  useEffect(() => {
    if (mark) beamPlayed = true;
  }, [mark]);

  // Replay the motion on hover or focus once it has rested.
  const [plays, setPlays] = useState(0);
  const lastPlay = useRef(0);
  useEffect(() => {
    lastPlay.current = Date.now();
  }, []);
  const replay = () => {
    const now = Date.now();
    if (now - lastPlay.current < REST_AFTER_MS) return;
    lastPlay.current = now;
    setPlays((n) => n + 1);
  };

  return (
    <div
      data-testid={testId}
      data-empty-kind={kind}
      data-empty-size={resolved}
      className={`es ${compact ? 'es-compact' : ''} ${className}`}
      onPointerEnter={replay}
      onFocus={replay}
    >
      <div key={scene ? undefined : plays} className={scene ? 'es-pic es-pic-clay' : 'es-pic'}>
        {scene ? (
          <EmptyPicture scene={scene} wake={plays} />
        ) : (
          <>
            <span className="es-shadow" aria-hidden="true" />
            {mark ? <LighthouseMark size={92} className="es-mark" /> : null}
            {mark ? (
              // The light: drawn over the mark from its lantern to the right; it only moves the first time.
              <svg className="es-art es-lightsvg" viewBox="0 0 96 96" aria-hidden="true" focusable="false">
                <defs>
                  <linearGradient id={`${p}-beam`} x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0" style={{ stopColor: 'var(--coral)', stopOpacity: 0.38 }} />
                    <stop offset="1" style={{ stopColor: 'var(--coral)', stopOpacity: 0 }} />
                  </linearGradient>
                </defs>
                <path className="es-beam" data-testid={beam && plays === 0 ? 'empty-beam' : undefined} data-play={beam && plays === 0 ? 'true' : 'false'} d="M44 26 L190 -6 L190 58 Z" fill={`url(#${p}-beam)`} />
                <circle className="es-beam" data-play={beam && plays === 0 ? 'true' : 'false'} cx="44" cy="26" r="6" style={{ fill: 'var(--coral)', fillOpacity: 0.3 }} />
              </svg>
            ) : (
              <svg className="es-art" viewBox="0 0 96 96" aria-hidden="true" focusable="false">
                <Art kind={kind} p={p} />
              </svg>
            )}
            {hasAccent ? (
              <svg className="es-acc" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <Accent kind={kind} />
              </svg>
            ) : null}
          </>
        )}
      </div>
      <div className="es-text">
        <h3 className="es-title">{title}</h3>
        {children ? <p className="es-body">{children}</p> : null}
      </div>
      {actions ? <div className="es-actions">{actions}</div> : null}
    </div>
  );
}
