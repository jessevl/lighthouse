/**
 * @file TvView.tsx
 * @description Watch › Live broadcasts, the player page: one channel on the screen, as a video has its page. Built on
 * the video page's frame (watch.css: wt-vbody, wt-theater, wt-frame, wt-vinfo, wt-vcols) so the two read as one. The
 * bar: Back to the guide page (TvGuideView), the crumb "Live broadcasts › 1 BBC Earth" and the lights. The screen
 * (`[data-tv-slot="stage"]`; TvHost lays the picture and the video's controls over it, TvAmbient glows round it with
 * the lights down); under it, as under a video, the title (what is on, else the channel), the channel row (logo,
 * number, name, Live, the times and category; the sleep timer and Favourite as pills), the description box (On now,
 * its times and time left, the episode and what it is about) and Coming up (Next and Later) in the side column. Then
 * Also on now: the channel's own shelf as tiles, to change channel in a click. The foot line, as the video's: the
 * channel, what is on, the time left and when it ends. With nothing on (the sleep timer, a cold start) it goes back
 * to the guide page.
 * The lights (D, the bar) are the video page's. Keys (useTvKeys): ↑ ↓ channel, digits a number, Backspace the channel
 * before, Space play, ← → volume, M mute, F full screen, P float, I picture in picture, C captions, D lights, S sleep
 * timer, Esc back to the guide. Leaving the page keeps the channel on in the floating window (desktop; TvFloat); on the phone it stops.
 * Used by: components/tv/LazyTv.
 */
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { FootLine } from '@/components/ui/FootLine';
import { LightsButton } from '@/components/watch/LightsButton';
import { useClock } from '@/hooks/useClock';
import { LineIcon } from '@/icons/LineIcon';
import { tvEngine, useTvStore } from '@/lib/tv/engine';
import { clockOf, detailOf, leftText, nowNext, spanOf } from '@/lib/tv/guide';
import { numbersOf, shelvesOf } from '@/lib/tv/lineup';
import { useMediaStore } from '@/stores/media';
import type { TvChannel, TvProgramme } from '@/types/api';
import { floatTv } from './open-tv';
import { TvAmbient } from './TvAmbient';
import { TvLogo } from './TvLogo';
import { TvTile } from './TvTile';
import { useTvKeys } from './useTvKeys';
import './tv.css';

/** Under the screen, as the video page has it: the title (what is on, else the channel), and the channel row. */
function NowHeader({ channel, number, on }: { channel: TvChannel; number: number | null; on: TvProgramme | null }) {
  const favourite = useTvStore((s) => s.favourites.includes(channel.id));
  const sleep = useTvStore((s) => s.sleep);
  const playing = useTvStore((s) => s.playing);
  const line = [on ? spanOf(on) : channel.quality ?? '', on?.category ?? ''].filter(Boolean).join(' · ');
  return (
    <header className="wt-vinfo" data-testid="tv-now">
      <h2 className="wt-vtitle">{on?.title ?? channel.name}</h2>
      <div className="wt-chanrow">
        <span className="wt-chanlink tv-chanlink">
          <TvLogo channel={channel} size="sm" />
          <span className="wt-chanlink-text">
            <b>
              {number ? <span className="tv-num">{number}</span> : null}
              {channel.name}
            </b>
            <span>
              <span className="tv-live" data-on={playing || undefined}>
                Live
              </span>
              {line ? ` ${line}` : ''}
            </span>
          </span>
        </span>
        <span className="wt-chanrow-acts">
          {sleep ? (
            <button type="button" className="lh-tool wt-pill" aria-pressed="true" onClick={() => tvEngine.setSleep(null)} title="Turn the sleep timer off" data-testid="tv-sleep-pill">
              <LineIcon name="sleep" size={14} inherit />
              Off at {clockOf(sleep.at)}
            </button>
          ) : null}
          <button type="button" className="lh-tool wt-pill" aria-pressed={favourite} onClick={() => tvEngine.toggleFavourite(channel)} aria-label={favourite ? `Remove ${channel.name} from favourites` : `Add ${channel.name} to favourites`} data-testid="tv-favourite">
            <LineIcon name={favourite ? 'check' : 'star'} size={14} inherit />
            {favourite ? 'Favourite' : 'Add to favourites'}
          </button>
        </span>
      </div>
    </header>
  );
}

/** The description box: On now with its times, time left and episode, then what it is about. */
function OnNow({ on, now }: { on: TvProgramme | null; now: number }) {
  if (!on) {
    return (
      <div className="wt-descbox" data-testid="tv-about">
        <p className="wt-quiet tv-about-none">This channel has no programme guide.</p>
      </div>
    );
  }
  const detail = detailOf(on);
  return (
    <div className="wt-descbox" data-testid="tv-about">
      <span className="wt-desc-meta">{['On now', spanOf(on), leftText(on, now)].join(' · ')}</span>
      {detail ? <p className="tv-about-detail">{detail}</p> : null}
      {on.description ? <p className="tv-about-desc">{on.description}</p> : null}
    </div>
  );
}

/** The side column, as the video page's Next in Watch later: what comes on next on this channel. */
function ComingUp({ next, later }: { next: TvProgramme | null; later: TvProgramme | null }) {
  const rows = [next, later].filter((p): p is TvProgramme => !!p);
  if (!rows.length) return null;
  return (
    <section className="wt-vsec" aria-label="Coming up" data-testid="tv-coming">
      <h3 className="wt-sec">Coming up</h3>
      {rows.map((p, i) => (
        <div key={p.start} className="wt-next tv-coming-row">
          <span className="wt-next-th">{p.image ? <img src={p.image} alt="" decoding="async" loading="lazy" draggable={false} /> : null}</span>
          <span className="wt-next-text">
            <span className="wt-next-title">{p.title}</span>
            <span className="wt-meta">{[i === 0 ? 'Next' : 'Later', clockOf(p.start), detailOf(p)].filter(Boolean).join(' · ')}</span>
          </span>
        </div>
      ))}
    </section>
  );
}

export function TvView({ phone }: { phone: boolean }) {
  const listing = useTvStore((s) => s.listing);
  const channel = useTvStore((s) => s.channel);
  const guide = useTvStore((s) => s.guide);
  const favourites = useTvStore((s) => s.favourites);
  const unplayable = useTvStore((s) => s.unplayable);
  const channels = useMemo(() => listing?.channels ?? [], [listing]);
  const numbers = useMemo(() => numbersOf(channels), [channels]);
  const now = useClock();
  const back = useCallback(() => useMediaStore.getState().setWatchView({ name: 'tv' }), []);
  // Zapping from the row under the screen: the screen is at the top, so it comes back into view.
  const screenRef = useRef<HTMLDivElement>(null);
  const tune = (to: TvChannel) => {
    tvEngine.tune(to);
    const el = screenRef.current;
    const box = el?.getBoundingClientRect();
    if (el && box && box.bottom < 80 && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'start', behavior: 'smooth' });
  };

  useEffect(() => {
    void tvEngine.load();
  }, []);
  useEffect(() => {
    tvEngine.setOnPage(true);
    return () => tvEngine.setOnPage(false);
  }, []);
  useEffect(() => {
    void tvEngine.loadGuide(now);
  }, [now]);
  // Nothing on (the sleep timer turned it off, or the page was opened cold): the guide page greets instead.
  useEffect(() => {
    if (!channel) back();
  }, [channel, back]);
  // The phone has no floating window: leaving the player turns the channel off.
  useEffect(() => (phone ? () => tvEngine.stop() : undefined), [phone]);

  useTvKeys(true, { onFloat: phone ? undefined : floatTv, onBack: back });

  if (!channel) return null;
  const number = numbers.get(channel.id) ?? null;
  const { now: onNow, next, later } = nowNext(guide?.programmes[channel.id], now);
  const coming = <ComingUp next={next ?? null} later={later ?? null} />;
  const shelf = shelvesOf(channels).find((s) => s.group === channel.group);

  return (
    <>
      {phone ? null : (
        <div data-docked-bar data-testid="stage-bar" className="lh-dock wt-vbar">
          <button type="button" className="lh-tool" aria-label="Back to the guide" title="Back (Esc)" onClick={back}>
            <LineIcon name="back" size={18} />
          </button>
          <span className="lh-dock-count wt-crumb">
            <button type="button" className="wt-crumb-link" onClick={back}>
              Live broadcasts
            </button>
            <span aria-hidden="true"> › </span>
            <span className="wt-crumb-here">{[number, channel.name].filter(Boolean).join(' ')}</span>
          </span>
          <span style={{ flex: 1 }} />
          <LightsButton onToggle={() => tvEngine.toggleLights()} />
        </div>
      )}
      <div className="wt-vbody tv-body" data-layout={phone ? 'phone' : 'theater'} data-testid="tv-player">
        <div className="wt-theater">
          <div ref={screenRef} className="wt-frame" data-tv-slot="stage">
            <TvAmbient />
          </div>
        </div>
        <NowHeader channel={channel} number={number} on={onNow ?? null} />
        <div className="wt-vcols tv-vcols" data-solo={phone || undefined}>
          <div className="wt-vleft">
            <OnNow on={onNow ?? null} now={now} />
            {phone ? coming : null}
          </div>
          {phone ? null : <aside className="wt-vside" aria-label="Coming up">{coming}</aside>}
        </div>
        {shelf && shelf.channels.length > 1 ? (
          <section className="tv-browse" aria-label={`Also on: ${shelf.label}`}>
            <h3 className="wt-dayhead">
              Also on now <span className="wt-dayhead-n">{shelf.label}</span>
            </h3>
            <div className="tv-grid">
              {shelf.channels.map((c) => (
                <TvTile key={c.id} channel={c} number={numbers.get(c.id)} current={c.id === channel.id} favourite={favourites.includes(c.id)} unplayable={unplayable.includes(c.id)} onTune={tune} now={now} programmes={guide?.programmes[c.id]} />
              ))}
            </div>
          </section>
        ) : null}
      </div>
      {phone ? null : (
        <FootLine
          data-testid="tv-foot"
          left={<b>{[number, channel.name].filter(Boolean).join('  ')}</b>}
          middle={onNow ? <span>{onNow.title}</span> : undefined}
          right={onNow ? `${leftText(onNow, now)} · ends ${clockOf(onNow.stop)}` : undefined}
        />
      )}
    </>
  );
}
