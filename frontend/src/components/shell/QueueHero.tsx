/**
 * @file QueueHero.tsx
 * @description The hero at the top of the two queues, Up next and Watch later, in one form so they read as one: the
 * episode's or video's own picture (square or 16:9, its progress along its foot, Play on it), a soft glow of that
 * picture's colours behind the card, the kicker ("Next up · Hard Fork"), the title, the progress with how far in and
 * the time left, Play (Pause, Resume) and one quiet second action, and a summary line (what follows, when it all ends,
 * what is waiting in New). The clay picture (the radio desk, the little cinema) stands at the right, smaller; a narrow
 * band drops it. On the phone a hero with its own picture is compact (a thumbnail at the left, the title, Play and the summary line beside and under it) so the queue starts on the first screen, and the clay picture is left out; a hero with no picture of its own keeps the clay large on top with the title on its faded foot. Tokens only; e-ink has no glow and outlines the picture.
 * Used by: components/listen/OnAirBand, components/watch/WatchBand, components/tv/TvGuideView.
 */
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { LineIcon } from '@/icons/LineIcon';
import './onair.css';

export interface QueueHeroAction {
  label: string;
  onClick: () => void;
  testId?: string;
  disabled?: boolean;
}

interface QueueHeroProps {
  testId: string;
  ariaLabel: string;
  phone: boolean;
  /** The clay picture and its test id; none for a hero without one (Live broadcasts' guide). */
  desk?: ReactNode;
  deskTestId?: string;
  /** The item's own picture; null keeps the card to its words (nothing in the queue yet). */
  art: { node: ReactNode; shape: 'video' | 'square'; onPress?: () => void; corner?: string } | null;
  /** The picture's address, for the glow. */
  glow?: string | null;
  kicker: string;
  title: string;
  /** 0 to 1; null hides the progress. */
  fraction: number | null;
  /** Beside the progress, or alone under the title: "5 min in · 26 min left". */
  detail?: string;
  playing: boolean;
  /** Play (Pause, Resume); none while there is nothing to play. */
  primary?: QueueHeroAction & { icon?: 'playsolid' | 'pausesolid' };
  secondary?: QueueHeroAction;
  summary?: ReactNode;
  summaryTestId: string;
  /** Names the item in the hero; when it changes while the hero is on screen (Play moved another item up), the hero rises in and a "Now playing" mark shows for a moment. */
  arriveKey?: string;
}

const cssUrl = (u: string) => `url("${u.replace(/["\\\n]/g, '')}")`;

export function QueueHero({ testId, ariaLabel, phone, desk, deskTestId, art, glow, kicker, title, fraction, detail, playing, primary, secondary, summary, summaryTestId, arriveKey }: QueueHeroProps) {
  // The mark: a new key (not at mount) arms it for 3 s; it shows while the new item plays.
  const [seen, setSeen] = useState(arriveKey);
  const [armed, setArmed] = useState(false);
  if (seen !== arriveKey) {
    setSeen(arriveKey);
    setArmed(arriveKey != null && seen != null);
  }
  useEffect(() => {
    if (!armed) return;
    const t = window.setTimeout(() => setArmed(false), 3000);
    return () => window.clearTimeout(t);
  }, [armed, arriveKey]);
  const arrived = armed && playing;
  const pct = fraction == null ? null : Math.round(Math.max(0, Math.min(1, fraction)) * 100);
  return (
    <div className="lh-ob-wrap">
      <div className="lh-ob" data-arrived={arrived || undefined} data-testid={testId} data-phone={phone || undefined} data-art={art ? art.shape : undefined} data-desk={desk ? undefined : 'none'} style={glow && !phone ? ({ '--lh-ob-glow': cssUrl(glow) } as CSSProperties) : undefined}>
        {glow && !phone ? <span className="lh-ob-glow" aria-hidden="true" /> : null}
        {art ? (
          <button type="button" className="lh-ob-art" data-shape={art.shape} onClick={art.onPress ?? primary?.onClick} tabIndex={-1} aria-hidden="true">
            {art.node}
            {art.corner ? <span className="wt-dur">{art.corner}</span> : null}
            {pct != null && pct > 0 ? (
              <span className="lh-ob-art-prog">
                <b style={{ width: `${pct}%` }} />
              </span>
            ) : null}
            <span className="lh-ob-art-play">
              <LineIcon name={playing ? 'pausesolid' : 'playsolid'} size={22} inherit />
            </span>
          </button>
        ) : null}
        <section className="lh-ob-hero" aria-label={ariaLabel}>
          <span className="lh-ob-kick">
            <span className="lh-ob-kick-text">{kicker}</span>
            {arrived ? <b className="lh-ob-mark">Now playing</b> : null}
          </span>
          <h2>{title}</h2>
          {pct != null && pct > 0 ? (
            <div className="lh-ob-prog">
              <div className="lh-ob-bar" role="progressbar" aria-label="Progress" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
                <span style={{ width: `${pct}%` }} />
              </div>
              {detail ? <span className="lh-ob-detail">{detail}</span> : null}
            </div>
          ) : detail ? (
            <div className="lh-ob-detail">{detail}</div>
          ) : null}
          {primary ? (
            <div className="lh-ob-actions">
              <button type="button" className="lh-ob-cta" onClick={primary.onClick} disabled={primary.disabled} data-testid={primary.testId}>
                <LineIcon name={primary.icon ?? (playing ? 'pausesolid' : 'playsolid')} size={16} inherit />
                {primary.label}
              </button>
              {secondary ? (
                <button type="button" className="lh-ob-ghost" onClick={secondary.onClick} disabled={secondary.disabled} data-testid={secondary.testId}>
                  {secondary.label}
                </button>
              ) : null}
            </div>
          ) : null}
          {summary ? (
            <p className="lh-ob-summary" data-testid={summaryTestId}>
              {summary}
            </p>
          ) : null}
        </section>
        {desk ? (
          <div className="lh-ob-desk" data-testid={deskTestId} aria-hidden="true">
            {desk}
          </div>
        ) : null}
      </div>
    </div>
  );
}
