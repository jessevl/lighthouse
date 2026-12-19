/**
 * @file TodayPills.tsx
 * @description Two pills after the date in Today's bar. "This week · 2 h 58 m" shows seven small bars (today's in coral; none while nothing was read this week, so no dotted line stands in for them) and opens the reading week in a popover. "What's new in 0.2 · 3 changes · Open" wears a clay parcel and shows only while this build's notes have not been opened on this device; Open lists the notes, and the pill is gone once the popover closes. Narrow stages drop This week first, then What's new (container queries in todayPills.css). On the phone the two sit in a row under the large title.
 *
 * First, after three days or more away, "While you were away" (AwayCard): its card streams an AI digest of what came in.
 * Used by: EditionBar.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ParcelPicture } from '@/components/pictures/LazyPictures';
import { ReadingWeekCard } from '@/components/ui/ReadingWeekCard';
import { formatActive, useReadingWeek } from '@/lib/reading-week';
import { bundledWhatsNew } from '@/lib/whatsNew';
import { useAway } from '@/hooks/useAway';
import { AwayCard, AwayPillLabel } from './AwayCard';
import './todayPills.css';

/** A card under its pill: closes on Escape and on a press outside, and gives focus back to the pill. */
function Popover({ anchor, label, onClose, children }: { anchor: HTMLElement | null; label: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const rect = anchor?.getBoundingClientRect();
  useEffect(() => {
    const away = (e: PointerEvent) => {
      if (e.target instanceof Node && !ref.current?.contains(e.target) && !anchor?.contains(e.target)) onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      onClose();
      anchor?.focus();
    };
    document.addEventListener('pointerdown', away, true);
    document.addEventListener('keydown', key, true);
    ref.current?.focus();
    return () => {
      document.removeEventListener('pointerdown', away, true);
      document.removeEventListener('keydown', key, true);
    };
  }, [anchor, onClose]);
  if (!rect) return null;
  const left = Math.max(8, Math.min(rect.left, window.innerWidth - 328));
  return createPortal(
    <div ref={ref} className="tp-pop" role="dialog" aria-label={label} tabIndex={-1} style={{ left, top: rect.bottom + 6 }}>
      {children}
    </div>,
    document.body,
  );
}

function WeekPill() {
  const week = useReadingWeek();
  const [open, setOpen] = useState(false);
  const [button, setButton] = useState<HTMLButtonElement | null>(null);
  const total = formatActive(week.totalMs);
  return (
    <>
      <button ref={setButton} type="button" className="tp-pill tp-week" data-testid="edition-week-pill" aria-haspopup="dialog" aria-expanded={open} aria-label={`This week, ${total} read. Show the week`} onClick={() => setOpen(!open)}>
        {week.totalMs > 0 ? (
          <span className="tp-bars" aria-hidden="true">
            {week.bars.map((bar) => (
              <span key={bar.key} className="tp-bar" data-today={bar.isToday} data-empty={bar.ms === 0} style={bar.ms > 0 ? { height: `${Math.max(bar.fraction * 100, 20)}%` } : undefined} />
            ))}
          </span>
        ) : null}
        <span>This week</span>
        <span className="tp-meta">{total}</span>
      </button>
      {open ? (
        <Popover anchor={button} label="This week" onClose={() => setOpen(false)}>
          <ReadingWeekCard />
        </Popover>
      ) : null}
    </>
  );
}

function NewsPill() {
  const [whatsNew] = useState(bundledWhatsNew);
  const { release } = whatsNew;
  const [unseen, setUnseen] = useState(whatsNew.hasUnseen);
  const [open, setOpen] = useState(false);
  const [button, setButton] = useState<HTMLButtonElement | null>(null);
  if (!unseen && !open) return null;
  const count = release.notes.length;
  const close = () => {
    whatsNew.markSeen();
    setUnseen(false);
    setOpen(false);
  };
  return (
    <>
      <button ref={setButton} type="button" className="tp-pill tp-news" data-testid="edition-news-pill" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="tp-parcel" aria-hidden="true">
          <ParcelPicture />
        </span>
        <span>
          What&apos;s new<span className="tp-ver"> in {release.version}</span>
        </span>
        <span className="tp-meta tp-news-count">
          {count} {count === 1 ? 'change' : 'changes'}
        </span>
        <span className="tp-open">Open</span>
      </button>
      {open ? (
        <Popover anchor={button} label={`What's new in ${release.version}`} onClose={close}>
          <section className="tp-news-card" data-testid="whats-new-card">
            <h2>What&apos;s new in {release.version}</h2>
            <ul>
              {release.notes.map((note, i) => (
                <li key={i}>
                  <span className="tp-kind">{note.kind}</span>
                  {note.text}
                </li>
              ))}
            </ul>
          </section>
        </Popover>
      ) : null}
    </>
  );
}

function AwayPill() {
  const from = useAway();
  const [open, setOpen] = useState(false);
  const [gone, setGone] = useState(false);
  const [button, setButton] = useState<HTMLButtonElement | null>(null);
  if (from === null || (gone && !open)) return null;
  const close = () => {
    setOpen(false);
    setGone(true);
  };
  return (
    <>
      <button ref={setButton} type="button" className="tp-pill tp-away" data-testid="edition-away-pill" aria-haspopup="dialog" aria-expanded={open} onClick={() => (open ? close() : setOpen(true))}>
        <AwayPillLabel from={from} />
      </button>
      {open ? (
        <Popover anchor={button} label="While you were away" onClose={close}>
          <AwayCard since={from} onDone={close} />
        </Popover>
      ) : null}
    </>
  );
}

export function TodayPills() {
  return (
    <span className="tp-row" data-testid="edition-pills">
      <AwayPill />
      <WeekPill />
      <NewsPill />
    </span>
  );
}
