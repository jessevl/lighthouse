/**
 * @file TvGuideGrid.tsx
 * @description The guide as a TV shows it: the channels down the side (number, logo, name), the next six hours across
 * the top in half hours, each programme a block as long as it runs (lib/tv/grid), and a line through all of them at
 * now. A block on now shows how far in it is; the channel on screen is marked in coral. A click on a block tunes in to
 * its channel. The channels can be narrowed to a shelf or the favourites. The side column and the time row stay put
 * while the grid scrolls. A channel without a guide has one block: Live.
 * Used by: components/tv/TvView.
 */
import { useMemo, useState } from 'react';
import { useTvStore } from '@/lib/tv/engine';
import { blocksOf, gridStart, offsetOf, ticksOf } from '@/lib/tv/grid';
import { clockOf, detailOf, progressOf, spanOf } from '@/lib/tv/guide';
import { GROUP_LABELS, numbersOf, ordered } from '@/lib/tv/lineup';
import type { TvChannel } from '@/types/api';
import { TvLogo } from './TvLogo';

const HOURS = 6;

type Filter = 'all' | 'favourites' | TvChannel['group'];

export function TvGuideGrid({ now, phone, onTune }: { now: number; phone: boolean; onTune(c: TvChannel): void }) {
  const listing = useTvStore((s) => s.listing);
  const guide = useTvStore((s) => s.guide);
  const current = useTvStore((s) => s.channel?.id);
  const favourites = useTvStore((s) => s.favourites);
  const [filter, setFilter] = useState<Filter>('all');
  const pxPerMin = phone ? 3.2 : 4.4;
  const from = gridStart(now);
  const to = from + HOURS * 3_600_000;
  const width = ((to - from) / 60_000) * pxPerMin;
  const all = useMemo(() => ordered(listing?.channels ?? []), [listing]);
  const numbers = useMemo(() => numbersOf(listing?.channels ?? []), [listing]);
  const groups = useMemo(() => [...new Set(all.map((c) => c.group))], [all]);
  const rows = all.filter((c) => (filter === 'all' ? true : filter === 'favourites' ? favourites.includes(c.id) : c.group === filter));
  const nowX = offsetOf(now, from, pxPerMin);

  const chips: { id: Filter; label: string }[] = [{ id: 'all', label: 'All' }, ...(favourites.length ? [{ id: 'favourites' as Filter, label: 'Favourites' }] : []), ...groups.map((g) => ({ id: g as Filter, label: GROUP_LABELS[g] }))];

  return (
    <section className="tv-gg" aria-label="Guide" data-testid="tv-guide-grid">
      <div className="tv-gg-chips" role="radiogroup" aria-label="Show">
        {chips.map((c) => (
          <button key={c.id} type="button" role="radio" aria-checked={filter === c.id} className="tv-chip" onClick={() => setFilter(c.id)}>
            {c.label}
          </button>
        ))}
      </div>
      <div className="tv-gg-scroll" style={{ ['--gg-width' as string]: `${width}px` }}>
        <div className="tv-gg-head">
          <span className="tv-gg-corner">{clockOf(now)}</span>
          <span className="tv-gg-ticks">
            {ticksOf(from, to).map((t) => (
              <span key={t} className="tv-gg-tick" style={{ left: offsetOf(t, from, pxPerMin) }}>
                {clockOf(t)}
              </span>
            ))}
          </span>
        </div>
        {rows.map((c) => {
          const list = guide?.programmes[c.id];
          const blocks = blocksOf(list, from, to, pxPerMin);
          return (
            <div key={c.id} className="tv-gg-row" data-current={c.id === current || undefined}>
              <button type="button" className="tv-gg-side" onClick={() => onTune(c)} aria-label={`${c.name}, channel ${numbers.get(c.id)}`}>
                <span className="tv-num">{numbers.get(c.id)}</span>
                <TvLogo channel={c} size="sm" />
                <span className="tv-gg-name">{c.name}</span>
              </button>
              <span className="tv-gg-track">
                {blocks.length ? (
                  blocks.map((b) => {
                    const on = b.p.start <= now && now < b.p.stop;
                    return (
                      <button
                        key={b.p.start}
                        type="button"
                        className="tv-gg-block"
                        data-on={on || undefined}
                        data-cut-start={b.cutStart || undefined}
                        style={{ left: b.left, width: Math.max(0, b.width - 4) }}
                        onClick={() => onTune(c)}
                        title={[`${spanOf(b.p)} · ${b.p.title}`, detailOf(b.p), b.p.description].filter(Boolean).join('\n')}
                      >
                        <span className="tv-gg-title">{b.p.title}</span>
                        <span className="tv-gg-time">{on ? `${clockOf(b.p.start)} · on now` : clockOf(b.p.start)}</span>
                        {on ? (
                          <span className="tv-gg-progress" aria-hidden="true">
                            <b style={{ width: `${progressOf(b.p, now) * 100}%` }} />
                          </span>
                        ) : null}
                      </button>
                    );
                  })
                ) : (
                  <button type="button" className="tv-gg-block" data-on="true" data-none="true" style={{ left: 0, width: width - 4 }} onClick={() => onTune(c)}>
                    <span className="tv-gg-title">Live</span>
                    <span className="tv-gg-time">No guide for this channel</span>
                  </button>
                )}
              </span>
            </div>
          );
        })}
        <span className="tv-gg-now" style={{ left: `calc(var(--gg-side) + ${nowX}px)` }} aria-hidden="true" />
      </div>
      {rows.length === 0 ? <p className="tv-gg-empty">No favourites yet: the star on the picture adds the channel on screen.</p> : null}
    </section>
  );
}
