/**
 * @file ShowPage.tsx
 * @description A show's page, with the episodes as the point of it. The header: the show's picture large, its name, its description (the feed's, else its site), how often it publishes, the typical length and how many episodes, then the actions: Play latest, Latest to Up next and ⋯ (Copy feed address, Unfollow with a confirm). Under it, "Show settings", folded by default: where new episodes go, order, speed, intro and outro skips, how many to keep downloaded. Then every episode, newest first: a play button, the title, two lines of notes, the date it was published and its length, a progress line once started, and its state (playing, played, skipped, in Up next), with Add to Up next and Download (Remove download once it is on this device; a download made here stays until the episode is played).
 * Used by: ListenView.
 */
import { useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { Switch } from '@/components/settings/ui';
import { EmptyState } from '@/components/ui/EmptyState';
import { Menu, type MenuNode } from '@/components/ui/Menu';
import { LineIcon } from '@/icons/LineIcon';
import { enqueue, playNow, usePlayerState } from '@/lib/player/api';
import { useDownloadState } from '@/lib/player/downloads';
import { useFeedsStore } from '@/stores/feeds';
import { useMediaStore } from '@/stores/media';
import { useSettingsStore } from '@/stores/settings';
import { useToastsStore } from '@/stores/toasts';
import type { Entry, Feed, FeedMediaRules } from '@/types/api';
import { agoLabel, cadence, clock, episodeDate, formatSpan, plainNotes, secondsLeft, speedLabel, stepValue, typicalLength } from './model';
import { EpisodeMore } from './EpisodeMore';
import { DEFAULT_RULES, useEnsureRules, useRulesStore } from './rules';
import { DownloadButton } from './DownloadButton';
import { ShowArt } from './ShowArt';
import { UnfollowShow } from './UnfollowShow';
import { useEntryList, useNow } from './listenUi';
import { ViewFrame } from './ViewFrame';

const PAGE = 50;

const ARRIVAL_WORDS: Record<FeedMediaRules['arrival'], string> = { up_next: 'New episodes go to Up next', new: 'New episodes go to New', library: 'New episodes stay in the library' };

function Rule({ label, children, last }: { label: string; children: ReactNode; last?: boolean }) {
  return (
    <div className="lh-listen-rule" data-last={last || undefined}>
      <span>{label}</span>
      {children}
    </div>
  );
}

/** A sound rule as a switch showing what plays for this show (its own choice, else the Settings default); "Use the default" appears while the show has a choice of its own. */
function SoundRule({ label, value, fallback, onPick }: { label: string; value: '' | 'on' | 'off'; fallback: boolean; onPick: (v: '' | 'on' | 'off') => void }) {
  const id = useId();
  const on = value === '' ? fallback : value === 'on';
  return (
    <div className="lh-listen-rule">
      <span id={id}>{label}</span>
      <span className="lh-listen-pair">
        {value !== '' ? (
          <button type="button" className="lh-listen-link" onClick={() => onPick('')}>
            Use the default ({fallback ? 'on' : 'off'})
          </button>
        ) : (
          <span className="lh-listen-meta">Default</span>
        )}
        <Switch checked={on} onChange={(next) => onPick(next ? 'on' : 'off')} labelledBy={id} />
      </span>
    </div>
  );
}

function Choice<T extends string>({ value, options, label, onPick }: { value: T; options: ReadonlyArray<{ value: T; label: string }>; label: string; onPick: (v: T) => void }) {
  return (
    <span className="lh-seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" className="lh-sb" aria-pressed={value === o.value} onClick={() => onPick(o.value)}>
          {o.label}
        </button>
      ))}
    </span>
  );
}

function Stepper({ value, text, less, more, onStep }: { value: number; text: string; less: string; more: string; onStep: (delta: 1 | -1) => void }) {
  return (
    <span className="lh-listen-step" data-value={value}>
      <button type="button" aria-label={less} onClick={() => onStep(-1)}>
        −
      </button>
      <span aria-live="polite">{text}</span>
      <button type="button" aria-label={more} onClick={() => onStep(1)}>
        +
      </button>
    </span>
  );
}

/** The show's rules, folded under "Show settings" so the episodes come first. */
function ShowSettings({ rules, update }: { rules: FeedMediaRules; update: (partial: Partial<FeedMediaRules>) => void }) {
  const trimDefault = useSettingsStore((s) => s.trimSilence);
  const boostDefault = useSettingsStore((s) => s.voiceBoost);
  const summary = [ARRIVAL_WORDS[rules.arrival], rules.play_order === 'oldest' ? 'oldest first' : '', rules.speed !== 1 ? speedLabel(rules.speed) : '', rules.skip_intro ? `skips ${clock(rules.skip_intro)} of intro` : ''].filter(Boolean).join(' · ');
  return (
    <details className="lh-show-settings" data-testid="show-settings">
      <summary>
        <LineIcon name="settings" size={17} inherit />
        <span className="lh-show-settings-name">Show settings</span>
        <span className="lh-show-settings-sum">{summary}</span>
        <LineIcon name="chevdown" size={14} inherit className="lh-show-settings-chev" />
      </summary>
      <div className="lh-listen-rules" role="group" aria-label="This show's rules">
        <Rule label="New episodes">
          <Choice
            label="New episodes"
            value={rules.arrival}
            options={[
              { value: 'up_next', label: 'Up next' },
              { value: 'new', label: 'New' },
              { value: 'library', label: 'Library' },
            ]}
            onPick={(arrival) => update({ arrival })}
          />
        </Rule>
        <Rule label="Order">
          <Choice
            label="Order"
            value={rules.play_order}
            options={[
              { value: 'newest', label: 'Newest first' },
              { value: 'oldest', label: 'Oldest first' },
            ]}
            onPick={(play_order) => update({ play_order })}
          />
        </Rule>
        <Rule label="Speed">
          <Stepper value={rules.speed} text={speedLabel(rules.speed)} less="Slower" more="Faster" onStep={(d) => update({ speed: stepValue(rules.speed, 0.05, d, 0.5, 3) })} />
        </Rule>
        <Rule label="Skip intro">
          <span className="lh-listen-pair">
            <Stepper value={rules.skip_intro} text={clock(rules.skip_intro)} less="Skip less of the intro" more="Skip more of the intro" onStep={(d) => update({ skip_intro: stepValue(rules.skip_intro, 5, d, 0, 600) })} />
            <span className="lh-listen-meta">outro</span>
            <Stepper value={rules.skip_outro} text={clock(rules.skip_outro)} less="Skip less of the outro" more="Skip more of the outro" onStep={(d) => update({ skip_outro: stepValue(rules.skip_outro, 5, d, 0, 600) })} />
          </span>
        </Rule>
        <SoundRule label="Trim silence" value={rules.trim_silence ?? ''} fallback={trimDefault} onPick={(trim_silence) => update({ trim_silence })} />
        <SoundRule label="Voice boost" value={rules.voice_boost ?? ''} fallback={boostDefault} onPick={(voice_boost) => update({ voice_boost })} />
        <Rule label="Keep downloaded" last>
          <Choice
            label="Keep downloaded"
            value={rules.keep_downloads}
            options={[
              { value: 'none', label: 'None' },
              { value: 'latest2', label: 'Latest 2' },
              { value: 'queue', label: 'All in Up next' },
            ]}
            onPick={(keep_downloads) => update({ keep_downloads })}
          />
        </Rule>
      </div>
    </details>
  );
}

export function ShowPage({ feedId, onBack }: { feedId: string; onBack: () => void }) {
  const feed = useFeedsStore((s) => s.feeds.find((f) => f.id === feedId));
  const rules: FeedMediaRules = useRulesStore((s) => s.rules[feedId]) ?? DEFAULT_RULES;
  const update = (partial: Partial<FeedMediaRules>) => void useRulesStore.getState().update(feedId, partial);
  const player = usePlayerState();
  const upNext = useMediaStore((s) => s.upNext);
  const [limit, setLimit] = useState(PAGE);
  const list = useEntryList({ kind: 'show', order: 'published_at', direction: 'desc', limit }, `show-${limit}`, feedId);
  const played = useEntryList({ kind: 'show', media_state: 'played', limit: 1 }, 'show-played', feedId);
  const [menu, setMenu] = useState<{ x: number; y: number; opener: HTMLButtonElement | null } | null>(null);
  const [leaving, setLeaving] = useState(false);
  const moreRef = useRef<HTMLButtonElement>(null);
  const now = useNow();

  useEnsureRules([feedId]);
  // A different show starts again from its first page.
  const [limitFeed, setLimitFeed] = useState(feedId);
  if (limitFeed !== feedId) {
    setLimitFeed(feedId);
    setLimit(PAGE);
  }

  const queued = useMemo(() => new Set(upNext.map((i) => i.entry_id).filter((id): id is string => id != null)), [upNext]);
  const dates = useMemo(() => list.entries.map((e) => Date.parse(e.published_at) || 0), [list.entries]);
  const rhythm = cadence(dates);
  const length = typicalLength(list.entries.map((e) => e.duration ?? 0));
  const siteUrl = feed?.site_url;
  const host = useMemo(() => {
    try {
      return siteUrl ? new URL(siteUrl).hostname.replace(/^www\./, '') : '';
    } catch {
      return '';
    }
  }, [siteUrl]);
  const description = plainNotes((feed as (Feed & { description?: string }) | undefined)?.description, 320);
  const latest = list.entries[0];
  const waiting = list.entries.filter((e) => e.media_state === 'new').length;
  const facts = [rhythm, length, list.total ? `${list.total.toLocaleString('en-GB')} ${list.total === 1 ? 'episode' : 'episodes'}` : '', waiting ? `${waiting.toLocaleString('en-GB')} in New` : ''].filter(Boolean).join(' · ');

  if (!feed) {
    return (
      <ViewFrame icon="podcast" title="Show" testId="listen-show" onBack={onBack}>
        <div className="lh-listen-empty">
          <EmptyState kind="queue" scene="gramophone" size="full" title="Show not found" testId="listen-empty">
            You may have unfollowed it.
          </EmptyState>
        </div>
      </ViewFrame>
    );
  }

  const openMenu = () => {
    const rect = moreRef.current?.getBoundingClientRect();
    setMenu({ x: rect ? rect.right : 0, y: rect ? rect.bottom + 4 : 0, opener: moreRef.current });
  };
  const nodes: MenuNode[] = [
    {
      type: 'item',
      id: 'copy-feed',
      label: 'Copy feed address',
      icon: <LineIcon name="copylink" size={18} inherit />,
      onSelect: () => {
        void navigator.clipboard
          ?.writeText(feed.feed_url)
          .then(() => useToastsStore.getState().push({ message: 'Feed address copied', durationMs: 3000 }))
          .catch(() => useToastsStore.getState().push({ message: 'Could not copy the address', durationMs: 3000 }));
      },
    },
    { type: 'sep' },
    { type: 'item', id: 'unfollow', label: 'Unfollow…', icon: <LineIcon name="trash" size={18} inherit />, danger: true, onSelect: () => setLeaving(true) },
  ];
  const latestQueued = latest ? queued.has(latest.id) : false;
  const latestLoaded = latest ? player.entry?.id === latest.id : false;

  return (
    <ViewFrame
      icon="podcast"
      title={feed.title}
      meta="Show"
      testId="listen-show"
      onBack={onBack}
      compact
      footLeft={<b>{feed.title}</b>}
      footMiddle={list.total ? `${played.total.toLocaleString('en-GB')} of ${list.total.toLocaleString('en-GB')} played` : undefined}
      footRight={feed.checked_at && Date.parse(feed.checked_at) > 0 ? `Checked ${agoLabel(Date.parse(feed.checked_at), now)}` : undefined}
    >
      <div className="lh-show">
        <header className="lh-show-head" data-testid="show-head">
          <ShowArt feed={feed} size={136} radius={22} />
          <div className="lh-show-about">
            <span className="lh-show-kick">Show</span>
            <h1 className="lh-show-name">{feed.title}</h1>
            {description ? (
              <p className="lh-show-desc">{description}</p>
            ) : host ? (
              <a className="lh-show-site" href={feed.site_url} target="_blank" rel="noopener noreferrer">
                {host}
              </a>
            ) : null}
            {facts ? <p className="lh-show-facts">{facts}</p> : null}
            <div className="lh-show-actions">
              <button type="button" className="lh-listen-pill ink" disabled={!latest} onClick={() => latest && playNow('episode', latest)} data-testid="show-play-latest">
                <LineIcon name={latestLoaded && player.playing ? 'pausesolid' : 'playsolid'} size={14} inherit />
                {latestLoaded && player.playing ? 'Pause' : latestLoaded ? 'Resume latest' : 'Play latest'}
              </button>
              <button type="button" className="lh-listen-pill" disabled={!latest || latestQueued} onClick={() => latest && enqueue('episode', latest, 'last')}>
                <LineIcon name={latestQueued ? 'check' : 'upnext'} size={15} inherit />
                {latestQueued ? 'Latest is in Up next' : 'Latest to Up next'}
              </button>
              <button ref={moreRef} type="button" className="lh-listen-pill icon" aria-label="More: copy feed address, unfollow" title="More" aria-haspopup="menu" onClick={openMenu}>
                <LineIcon name="more" size={16} inherit />
              </button>
            </div>
          </div>
        </header>

        <ShowSettings rules={rules} update={update} />

        <section className="lh-show-episodes" aria-label="Episodes">
          <div className="lh-listen-day">Episodes</div>
          {list.entries.length === 0 && !list.loading ? (
            <p className="lh-listen-quiet">No episodes have been fetched for this show yet.</p>
          ) : (
            <ul className="lh-eps" aria-label="Episodes">
              {list.entries.map((entry) => (
                <EpisodeRow
                  key={entry.id}
                  entry={entry}
                  loaded={player.entry?.id === entry.id}
                  playing={player.entry?.id === entry.id && player.playing}
                  position={player.entry?.id === entry.id ? player.position : null}
                  queued={queued.has(entry.id) || entry.media_state === 'queued'}
                  speed={rules.speed}
                  now={now}
                />
              ))}
            </ul>
          )}
          {list.entries.length < list.total ? (
            <button type="button" className="lh-listen-pill lh-show-more" onClick={() => setLimit((n) => n + PAGE)}>
              Show older episodes
            </button>
          ) : null}
        </section>
      </div>
      {menu ? <Menu nodes={nodes} ariaLabel={`${feed.title} options`} x={menu.x} y={menu.y} onClose={() => setMenu(null)} restoreFocus={menu.opener} toggleAnchor={menu.opener} /> : null}
      <UnfollowShow feed={leaving ? feed : null} onClose={() => setLeaving(false)} onDone={onBack} />
    </ViewFrame>
  );
}

interface EpisodeRowProps {
  entry: Entry;
  loaded: boolean;
  playing: boolean;
  /** The live position while it is loaded. */
  position: number | null;
  queued: boolean;
  speed: number;
  now: number;
}

function EpisodeRow({ entry, loaded, playing, position, queued, speed, now }: EpisodeRowProps) {
  const state = entry.media_state;
  const duration = entry.duration || entry.progress?.duration || 0;
  const secs = position ?? entry.progress?.seconds ?? 0;
  const done = state === 'played';
  const started = !done && secs > 0 && duration > 0 && secs < duration - 5;
  const left = started ? secondsLeft(duration, secs, speed) : 0;
  const notes = plainNotes(entry.content, 260);
  const published = episodeDate(Date.parse(entry.published_at) || 0, now);
  const length = started ? `${formatSpan(left)} left` : duration ? formatSpan(duration) : '';
  const rowState = loaded ? 'playing' : (state ?? undefined);
  const downloaded = useDownloadState(entry);

  return (
    <li className="lh-ep" data-state={rowState} data-testid="episode-row">
      <button type="button" className="lh-ep-play" onClick={() => playNow('episode', entry)} aria-label={playing ? `Pause ${entry.title}` : `Play ${entry.title}`} title={playing ? 'Pause' : 'Play'}>
        <LineIcon name={playing ? 'pausesolid' : 'playsolid'} size={15} inherit />
      </button>
      <button type="button" className="lh-ep-main" onClick={() => playNow('episode', entry)} aria-label={`${playing ? 'Pause' : 'Play'} ${entry.title}`} tabIndex={-1}>
        <span className="lh-ep-title">{entry.title}</span>
        {notes ? <span className="lh-ep-desc">{notes}</span> : null}
        <span className="lh-ep-meta">
          <span>{[published, length].filter(Boolean).join(' · ')}</span>
          {started ? (
            <span className="lh-listen-prog lh-ep-prog" aria-hidden="true" data-live={loaded || undefined}>
              <i style={{ width: `${Math.round((secs / duration) * 100)}%` }} />
            </span>
          ) : null}
          {loaded ? <span className="lh-listen-tag hot">{playing ? 'Playing' : 'Paused'}</span> : null}
          {!loaded && state === 'new' ? <span className="lh-listen-tag hot">New</span> : null}
          {!loaded && queued ? <span className="lh-listen-tag">In Up next</span> : null}
          {done ? (
            <span className="lh-ep-done">
              <LineIcon name="check" size={13} inherit />
              Played
            </span>
          ) : null}
          {state === 'skipped' ? <span className="lh-ep-done">Skipped</span> : null}
        </span>
      </button>
      {!queued && !loaded && !done ? (
        <button type="button" className="lh-listen-ico lh-ep-add" onClick={() => enqueue('episode', entry, 'last')} aria-label={`Add ${entry.title} to Up next`} title="Add to Up next">
          <LineIcon name="upnext" size={17} inherit />
        </button>
      ) : null}
      {!done || downloaded !== 'none' ? <DownloadButton entry={entry} className="lh-ep-add" /> : null}
      <EpisodeMore entry={entry} className="lh-listen-ico lh-ep-add" />
    </li>
  );
}
