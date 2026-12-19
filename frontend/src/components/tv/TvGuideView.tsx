/**
 * @file TvGuideView.tsx
 * @description Watch › Live broadcasts, the guide page: what to watch, as New is for videos. The hero (the queues'
 * QueueHero) greets the time of day and offers the channel watched last with what is on it now (or, while a channel
 * plays in the floating window, that channel, with Back to the screen; after the sleep timer, Sleep well and the
 * channel again), and a few channels to start with, chosen by the hour (lib/tv/suggest). Then the lineup, as channels
 * or as the guide (the switch is in the bar): the shelves (Favourites first, then Nature, History and science, Travel
 * and motoring, Slow and cosy, Concerts, News) as numbered tiles with what is on and how far in, or a grid of the next
 * six hours (TvGuideGrid). Picking a channel tunes in and opens the player page (TvView), as a video opens its page.
 * The guide moves on by itself (a 30 s clock) and is asked for again every half hour. A browser that cannot play HLS
 * itself (Firefox) is told so.
 * Used by: components/tv/LazyTv.
 */
import { useEffect, useMemo } from 'react';
import { QueueHero } from '@/components/shell/QueueHero';
import { StageBar } from '@/components/shell/StageBar';
import { FootLine } from '@/components/ui/FootLine';
import { useClock } from '@/hooks/useClock';
import { LineIcon } from '@/icons/LineIcon';
import { tvEngine, useTvStore } from '@/lib/tv/engine';
import { leftText, nowNext, progressOf, spanOf } from '@/lib/tv/guide';
import { numbersOf, playsHls, shelvesOf, type Shelf } from '@/lib/tv/lineup';
import { dayPartOf, GREETINGS, suggestionsOf } from '@/lib/tv/suggest';
import type { TvChannel, TvGuide, TvProgramme } from '@/types/api';
import { openPlayer, watchChannel } from './open-tv';
import { TvGuideGrid } from './TvGuideGrid';
import { TvLogo } from './TvLogo';
import { TvTile } from './TvTile';
import './tv.css';


/** The hero's picture: the programme's own, else the channel's logo on a dark plate. */
function Art({ channel, on }: { channel: TvChannel; on: TvProgramme | null }) {
  return on?.image ? (
    <img src={on.image} alt="" decoding="async" loading="lazy" draggable={false} />
  ) : (
    <span className="tv-hero-logo">
      <TvLogo channel={channel} size="lg" />
    </span>
  );
}

function Hero({ channels, guide, now, canPlay, phone }: { channels: TvChannel[]; guide: TvGuide | null; now: number; canPlay: boolean; phone: boolean }) {
  const last = useTvStore((s) => s.last);
  const slept = useTvStore((s) => s.slept);
  const loading = useTvStore((s) => s.loading);
  const playingChannel = useTvStore((s) => s.channel);
  const playing = useTvStore((s) => s.playing);
  const date = new Date(now);
  const part = dayPartOf(date);
  const { hello, mood } = GREETINGS[part];
  const onOf = (c: TvChannel) => nowNext(guide?.programmes[c.id], now).now ?? null;

  if (!canPlay) {
    return <QueueHero testId="tv-welcome" ariaLabel="Live broadcasts" phone={phone} art={null} kicker="Live broadcasts" title="This browser cannot play live broadcasts" detail="Chrome, Edge and Safari can." fraction={null} playing={false} summaryTestId="tv-picks" />;
  }
  const focus = playingChannel ?? slept ?? channels.find((c) => c.id === last) ?? null;
  const picks = suggestionsOf(channels, guide, part, date.getHours(), now)
    .filter((c) => c.id !== focus?.id)
    .slice(0, 3);
  const summary = picks.length ? (
    <>
      {focus ? 'Or try ' : `${mood} Try `}
      {picks.map((c, i) => (
        <span key={c.id}>
          {i > 0 ? (i === picks.length - 1 ? ' or ' : ', ') : ''}
          <button type="button" onClick={() => watchChannel(c)}>
            {c.name}
          </button>
        </span>
      ))}
    </>
  ) : null;

  if (!focus) {
    return (
      <QueueHero
        testId="tv-welcome"
        ariaLabel="Live broadcasts"
        phone={phone}
        art={null}
        kicker={hello}
        title={channels.length ? mood : loading ? 'Checking which channels are on air…' : 'No channels on air just now'}
        fraction={null}
        playing={false}
        primary={picks[0] ? { label: `Watch ${picks[0].name}`, onClick: () => watchChannel(picks[0]) } : undefined}
        summary={picks.length > 1 ? summary : null}
        summaryTestId="tv-picks"
      />
    );
  }
  const on = onOf(focus);
  const kicker = playingChannel ? `On now · ${focus.name}` : slept ? 'Sleep well' : `${hello} · Carry on with ${focus.name}`;
  const title = slept && !playingChannel ? `The sleep timer turned ${slept.name} off.` : (on?.title ?? focus.name);
  return (
    <QueueHero
      testId="tv-welcome"
      ariaLabel="Live broadcasts"
      phone={phone}
      art={{ node: <Art channel={focus} on={on} />, shape: 'video', onPress: () => (playingChannel ? openPlayer() : watchChannel(focus)) }}
      glow={on?.image ?? null}
      kicker={kicker}
      title={title}
      fraction={on ? progressOf(on, now) : null}
      detail={on ? `Live · ${spanOf(on)} · ${leftText(on, now)}` : 'Live'}
      playing={playingChannel ? playing : false}
      primary={playingChannel ? { label: 'Back to the screen', icon: 'playsolid', onClick: openPlayer, testId: 'tv-back-to-screen' } : { label: slept ? 'Turn it back on' : 'Watch', icon: 'playsolid', onClick: () => watchChannel(focus), testId: 'tv-carry-on' }}
      summary={summary}
      summaryTestId="tv-picks"
    />
  );
}

export function TvGuideView({ phone }: { phone: boolean }) {
  const listing = useTvStore((s) => s.listing);
  const loading = useTvStore((s) => s.loading);
  const error = useTvStore((s) => s.error);
  const channel = useTvStore((s) => s.channel);
  const guide = useTvStore((s) => s.guide);
  const favourites = useTvStore((s) => s.favourites);
  const view = useTvStore((s) => s.view);
  const unplayable = useTvStore((s) => s.unplayable);
  const channels = useMemo(() => listing?.channels ?? [], [listing]);
  const numbers = useMemo(() => numbersOf(channels), [channels]);
  const shelves = useMemo<Shelf[]>(() => {
    const favs = channels.filter((c) => favourites.includes(c.id)).sort((x, y) => (numbers.get(x.id) ?? 0) - (numbers.get(y.id) ?? 0));
    const base = shelvesOf(channels);
    return favs.length ? [{ group: 'favourites', label: 'Favourites', channels: favs }, ...base] : base;
  }, [channels, favourites, numbers]);
  const canPlay = useMemo(() => typeof document === 'undefined' || playsHls((t) => document.createElement('video').canPlayType(t)), []);
  const now = useClock();

  useEffect(() => {
    void tvEngine.load();
  }, []);
  // The guide, now and every half hour while the page shows (the engine asks only once it is old).
  useEffect(() => {
    void tvEngine.loadGuide(now);
  }, [now]);

  const onNow = channel ? nowNext(guide?.programmes[channel.id], now).now : null;
  const seg = (
    <span className="tv-seg" role="tablist" aria-label="Show">
      <button type="button" role="tab" aria-selected={view === 'channels'} className="tv-seg-btn" onClick={() => tvEngine.setView('channels')}>
        <LineIcon name="tv" size={15} inherit />
        Channels
      </button>
      <button type="button" role="tab" aria-selected={view === 'guide'} className="tv-seg-btn" onClick={() => tvEngine.setView('guide')} data-testid="tv-guide-tab">
        <LineIcon name="guide" size={15} inherit />
        Guide
      </button>
    </span>
  );

  return (
    <>
      {phone ? null : <StageBar icon={<LineIcon name="tv" size={20} />} title="Live broadcasts" meta={listing ? `${channels.length} channels` : undefined} actions={seg} />}
      <div className="wt-body tv-body tv-guide-page" data-testid="tv-view">
        <div className="tv-guide-col">
          <Hero channels={channels} guide={guide} now={now} canPlay={canPlay} phone={phone} />
          {phone ? <div className="tv-guide-seg">{seg}</div> : null}
          {error ? (
            <p className="tv-note-page">
              {error}{' '}
              <button type="button" className="lh-tool" onClick={() => void tvEngine.load()}>
                Try again
              </button>
            </p>
          ) : loading && !listing ? (
            <p className="tv-note-page" role="status">
              Checking which channels are on air…
            </p>
          ) : null}
          {view === 'guide' && listing ? (
            <TvGuideGrid now={now} phone={phone} onTune={watchChannel} />
          ) : (
            shelves.map((shelf) => (
              <section key={shelf.group} className="tv-shelf" aria-label={shelf.label}>
                <h3 className="wt-dayhead">
                  {shelf.label} <span className="wt-dayhead-n">{shelf.channels.length}</span>
                </h3>
                <div className="tv-grid">
                  {shelf.channels.map((c) => (
                    <TvTile key={c.id} channel={c} number={numbers.get(c.id)} current={c.id === channel?.id} favourite={favourites.includes(c.id)} unplayable={unplayable.includes(c.id)} onTune={watchChannel} now={now} programmes={guide?.programmes[c.id]} />
                  ))}
                </div>
              </section>
            ))
          )}
          {listing ? <p className="wt-quiet tv-credit">Free channels from their broadcasters and free TV services, found through iptv-org and i.mjh.nz; programme guides from i.mjh.nz.</p> : null}
        </div>
      </div>
      {phone ? null : (
        <FootLine
          data-testid="tv-foot"
          left={<b>Live broadcasts</b>}
          middle={channel ? <span>{[`On now: ${[numbers.get(channel.id), channel.name].filter(Boolean).join(' ')}`, onNow?.title].filter(Boolean).join(' · ')}</span> : undefined}
          right={listing ? `${channels.length} channels` : undefined}
        />
      )}
    </>
  );
}
