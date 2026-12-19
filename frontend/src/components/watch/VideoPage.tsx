/**
 * @file VideoPage.tsx
 * @description The video page. The bar says where you came from (a Back button, "Watch later › Workbench") and holds the lights (LightsButton). Live broadcasts (components/tv/TvView) is built on this page's frame, so the two read as one: the same screen, title, channel row, description box, side column, controls on the picture and foot line. In the theater layout (the default) the video spans the stage, 16:9 and at most 78 % of its height, on a black band; under it the calm title, the channel row (avatar, name, when and how long; Watch later, Listen only, Open on YouTube and More), then two columns: the description (folded to four lines, timestamps seek) and the comments on the left, the chapters and Next in Watch later on the right. The Default layout (`KEYS.videoLayout`) keeps the video in a column with chapters and Next beside it. The controls live on the video (VideoHost, VideoControls). The foot line says which chapter, how much is left and how much sponsor time was skipped. On a phone the frame is full width under the header and the blocks stack.
 * The lights (lib/youtube/layout) can go down, as TV's do: WatchView gives the page the dark theme's inks on a deeper dark, everything but the video rests dim until the pointer comes to it, and the video's colours glow round the frame (VideoAmbient). The foot line also says when the video ends.
 * Keys: Space and K, J and L (10 s), ← and → (5 s), [ and ] (speed), M (mute), C (captions), D (lights), T (theater), F (full screen), Esc (back). The ones that change a setting say so on the picture for a moment.
 * Used by: WatchView.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { api } from '@/api/client';
import { EmptyState } from '@/components/ui/EmptyState';
import { FootLine } from '@/components/ui/FootLine';
import { channelIdOfFeedUrl, followChannel } from '@/lib/youtube/follow';
import { Menu, type MenuNode } from '@/components/ui/Menu';
import { LineIcon } from '@/icons/LineIcon';
import { enqueue } from '@/lib/player/api';
import { chapterIndexAt, chaptersFor, rateLabel, stepRate } from '@/lib/youtube/chapters';
import { videoEngine, videoIdOf } from '@/lib/youtube/engine';
import { useClock } from '@/hooks/useClock';
import { clockOf } from '@/lib/clock';
import { endsAt } from '@/lib/youtube/ambient';
import { agoText, clock, formatSpan, timeLeft } from '@/lib/youtube/format';
import { toggleFullscreen } from '@/lib/youtube/fullscreen';
import { useVideoLayout } from '@/lib/youtube/layout';
import { sponsorSeconds } from '@/lib/youtube/sponsor';
import { sayOnVideo, useVideoStore } from '@/lib/youtube/store';
import { useChannels } from '@/stores/feeds';
import { useMediaStore } from '@/stores/media';
import { useSettingsStore } from '@/stores/settings';
import { useToastsStore } from '@/stores/toasts';
import type { Entry } from '@/types/api';
import { Comments } from './Comments';
import { usePlayerStore } from '@/lib/player/store';
import { descriptionHtml } from './description';
import { getOrigin, originLabel } from './origin';
import { floatAway, openVideo } from './open-video';
import { ChannelAvatar, Thumb } from './Thumb';
import { useShownTitle } from './useCalm';
import { LightsButton } from './LightsButton';
import { VideoAmbient } from './VideoAmbient';
import { useLockNote } from './useLockNote';

const isTyping = (t: EventTarget | null): boolean => {
  const el = t as HTMLElement | null;
  if (!el?.tagName) return false;
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable;
};

/** A menu of ours or the app's is open: it owns the keys. */
const menuOpen = (): boolean => !!document.querySelector('.lh-menu, .wt-vc-pop, [role="dialog"]');

function say(message: string): void {
  useToastsStore.getState().push({ message, durationMs: 3000 });
}

/** The description, folded to four lines with Show more when it is longer. */
function Description({ html, meta, onSeek }: { html: string; meta: string; onSeek: (sec: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  // New text starts folded.
  const [seenHtml, setSeenHtml] = useState(html);
  if (seenHtml !== html) {
    setSeenHtml(html);
    setOpen(false);
  }
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setLong(el.scrollHeight > el.clientHeight + 4 || open);
    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, [html, open]);
  const onClick = (e: React.MouseEvent) => {
    const a = (e.target as HTMLElement).closest<HTMLAnchorElement>('a[data-seek]');
    if (a) {
      e.preventDefault();
      onSeek(Number(a.dataset.seek));
      return;
    }
    // A click on the folded text opens it (not on a link).
    if (!open && long && !(e.target as HTMLElement).closest('a')) setOpen(true);
  };
  return (
    <div className="wt-descbox" data-open={open || undefined} data-long={long || undefined}>
      {meta ? <span className="wt-desc-meta">{meta}</span> : null}
      {html ? <div ref={ref} className="wt-desc" onClick={onClick} dangerouslySetInnerHTML={{ __html: html }} data-testid="video-description" /> : <p className="wt-quiet">No description.</p>}
      {long ? (
        <button type="button" className="wt-desc-more" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          {open ? 'Show less' : 'Show more'}
        </button>
      ) : null}
    </div>
  );
}

export function VideoPage({ entryId, phone }: { entryId: string; phone: boolean }) {
  const live = useVideoStore((s) => s.entry);
  // YouTube's own captions are on: our bar docks in a strip under the picture instead of lying over them (VideoHost).
  const ytCaptions = useVideoStore((s) => s.captionState === 'youtube' && !s.native);
  const [fetched, setFetched] = useState<Entry | null>(null);
  const [failed, setFailed] = useState(false);
  const entry = fetched?.id === entryId ? fetched : live?.id === entryId ? live : null;
  const position = useVideoStore((s) => s.position);
  const duration = useVideoStore((s) => s.duration) || entry?.duration || 0;
  const segments = useVideoStore((s) => s.segments);
  const skippedCount = useVideoStore((s) => s.skippedCount);
  const listenOnly = useVideoStore((s) => s.listenOnly);
  const layout = useVideoLayout((s) => s.layout);
  const lights = useVideoLayout((s) => s.lights);
  const eink = useSettingsStore((s) => s.einkMode);
  const rate = useVideoStore((s) => s.rate);
  const now = useClock(30_000);
  const channels = useChannels();
  const queue = useMediaStore((s) => s.watchLater);
  const setView = useMediaStore((s) => s.setWatchView);
  const [lockNote, dismissLockNote] = useLockNote(phone);
  const [menu, setMenu] = useState<{ x: number; y: number; opener: HTMLButtonElement | null } | null>(null);
  const [following, setFollowing] = useState(false);
  const moreRef = useRef<HTMLButtonElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);

  // The full entry (the description), and make sure the engine has this video. A video put aside for a podcast or a story waits for Play instead: coming back to its page does not take the player back.
  useEffect(() => {
    let alive = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a fetch effect: the failure flag clears as the next load starts
    setFailed(false);
    api
      .getEntry(entryId)
      .then((full) => {
        if (!alive) return;
        setFetched(full);
        videoEngine.refreshResume(full);
        if (useVideoStore.getState().entry?.id !== entryId && videoEngine.parkedAt(entryId) == null) videoEngine.open(full);
      })
      .catch(() => alive && !useVideoStore.getState().entry && setFailed(true));
    return () => {
      alive = false;
    };
  }, [entryId]);

  // A new video starts at the top of the page.
  useEffect(() => {
    bodyRef.current?.scrollTo({ top: 0 });
  }, [entryId]);

  const origin = getOrigin();
  const back = () => setView(origin);
  const title = useShownTitle(entry?.title ?? '');
  const chapters = useMemo(() => chaptersFor(entry), [entry]);
  const chapterIndex = chapterIndexAt(chapters, position);
  const html = useMemo(() => descriptionHtml(entry?.content), [entry?.content]);
  const feed = channels.find((c) => c.id === entry?.feed_id);
  const feedTitle = entry?.feed?.title ?? feed?.title ?? '';
  const upcoming = useMemo(() => queue.filter((i) => i.kind === 'video' && i.entry && i.entry_id !== entryId).slice(0, 4), [queue, entryId]);
  const queued = queue.find((i) => i.entry_id === entryId);

  // Keys.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target) || menuOpen()) return;
      const onControl = (e.target as HTMLElement | null)?.closest?.('button, a, select, [role="switch"], [role="slider"]');
      const s = useVideoStore.getState();
      let handled = true;
      switch (e.key) {
        case ' ':
        case 'k':
        case 'K':
          if (onControl && e.key === ' ') return;
          videoEngine.toggle();
          break;
        case 'j':
        case 'J':
          videoEngine.seekBy(-10);
          break;
        case 'p':
        case 'P':
          // The floating window is the desktop's; the phone keeps its capsule.
          if (usePlayerStore.getState().phone) return;
          floatAway();
          break;
        case 'l':
        case 'L':
          videoEngine.seekBy(10);
          break;
        case 'ArrowLeft':
          if ((e.target as HTMLElement | null)?.closest?.('[role="slider"], input')) return;
          videoEngine.seekBy(-5);
          break;
        case 'ArrowRight':
          if ((e.target as HTMLElement | null)?.closest?.('[role="slider"], input')) return;
          videoEngine.seekBy(5);
          break;
        case '[':
        case ']': {
          const r = stepRate(s.rate, e.key === '[' ? -1 : 1);
          videoEngine.setRate(r);
          sayOnVideo(r === 1 ? 'Normal speed' : `Speed ${rateLabel(r)}`);
          break;
        }
        case 'm':
        case 'M':
          videoEngine.toggleMute();
          sayOnVideo(useVideoStore.getState().muted ? 'Sound off' : 'Sound on');
          break;
        case 'c':
        case 'C':
          videoEngine.setCaptions(!s.captions);
          if (useVideoStore.getState().captionState !== 'none') sayOnVideo(s.captions ? 'Captions off' : 'Captions on');
          break;
        case 'd':
        case 'D':
          useVideoLayout.getState().toggleLights();
          sayOnVideo(useVideoLayout.getState().lights ? 'Lights down' : 'Lights up');
          break;
        case 't':
        case 'T':
          // The phone has one layout.
          if (usePlayerStore.getState().phone) return;
          useVideoLayout.getState().toggle();
          sayOnVideo(useVideoLayout.getState().layout === 'theater' ? 'Theater' : 'Default view');
          break;
        case 'f':
        case 'F':
          toggleFullscreen();
          break;
        case 'Escape':
          if (document.fullscreenElement) return;
          useMediaStore.getState().setWatchView(getOrigin());
          break;
        default:
          handled = false;
      }
      if (handled) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  // Not in the engine (put aside for a podcast, or the band was closed): the picture and a Play that resumes where it stopped.
  const parkedAt = live?.id === entryId ? null : videoEngine.parkedAt(entryId);
  const resume = () => {
    if (parkedAt != null) videoEngine.play();
    else if (entry) openVideo(entry);
  };

  const seek = (sec: number) => {
    videoEngine.seek(sec);
    videoEngine.play();
    document.querySelector('[data-video-slot="stage"]')?.scrollIntoView({ block: 'nearest', behavior: 'auto' });
  };

  if (!entry) {
    return (
      <div className="wt-body" data-testid="watch-video">
        <div className="wt-empty">
          {failed ? (
            <EmptyState kind="queue" scene="tv" size="full" title="Could not open that video" testId="watch-empty">
              Check your connection and try again.
            </EmptyState>
          ) : null}
        </div>
      </div>
    );
  }

  const originName = originLabel(origin, channels.find((c) => c.id === origin.feedId)?.title);
  const left = timeLeft(duration, position);
  const ends = position > 0 ? endsAt(duration, position, rate, now) : null;
  const chapter = chapterIndex >= 0 ? chapters[chapterIndex] : null;
  const minutes = duration ? `${Math.max(1, Math.round(duration / 60))} min` : '';
  const when = agoText(entry.published_at);
  const sponsor = sponsorSeconds(segments);
  const descMeta = [entry.published_at ? new Date(entry.published_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : '', duration ? clock(duration) : '', sponsor > 0 ? `${formatSpan(sponsor)} of sponsor skipped` : '']
    .filter(Boolean)
    .join(' · ');
  // A video opened from search sits under a quiet source: the channel is not followed until Follow is pressed.
  const channelId = channelIdOfFeedUrl(entry.feed?.feed_url);
  const unfollowed = !feed && !!channelId && entry.feed?.source_type === 'opened';
  const followChannelNow = async () => {
    if (!channelId || following) return;
    setFollowing(true);
    try {
      await followChannel(channelId);
      say(`Following ${feedTitle}`);
    } catch {
      say(`Could not follow ${feedTitle}`);
    } finally {
      setFollowing(false);
    }
  };
  const openChannel = () => {
    if (unfollowed && channelId) window.open(`https://www.youtube.com/channel/${encodeURIComponent(channelId)}`, '_blank', 'noopener,noreferrer');
    else if (entry.feed_id) setView({ name: 'channel', feedId: entry.feed_id });
  };
  const toggleLater = () => {
    if (queued) {
      void useMediaStore.getState().remove(queued.id);
      say('Removed from Watch later');
    } else {
      enqueue('video', entry, 'last');
      say('Added to Watch later');
    }
  };
  const copy = (text: string, done: string) => {
    void navigator.clipboard?.writeText(text).then(
      () => say(done),
      () => say('Could not copy the link'),
    );
  };
  const nodes: MenuNode[] = [
    { type: 'item', id: 'copy', label: 'Copy link', icon: <LineIcon name="copylink" size={16} />, onSelect: () => copy(entry.url, 'Link copied') },
    {
      type: 'item',
      id: 'copy-at',
      label: `Copy link at ${clock(position)}`,
      icon: <LineIcon name="recent" size={16} />,
      disabled: position < 1,
      onSelect: () => copy(`${entry.url}${entry.url.includes('?') ? '&' : '?'}t=${Math.floor(position)}s`, `Link at ${clock(position)} copied`),
    },
    {
      type: 'item',
      id: 'watched',
      label: 'Mark as watched',
      icon: <LineIcon name="check" size={16} />,
      onSelect: () => {
        void useMediaStore.getState().setState(entry.id, 'played');
        say('Marked as watched');
      },
    },
    { type: 'item', id: 'quality', label: 'Quality: YouTube chooses', hint: 'The embedded player gives apps no quality choice. It picks by your connection and the size of the frame.', icon: <LineIcon name="settings" size={16} />, disabled: true, attrs: { title: 'YouTube no longer lets embedded players set the quality; it chooses by your connection and the frame size.' }, onSelect: () => undefined },
    { type: 'item', id: 'native', label: 'Use YouTube’s own controls for this video', hint: 'Reloads it here at the same second with YouTube’s quality menu. Ours step aside until you switch back.', icon: <LineIcon name="watch" size={16} />, onSelect: () => videoEngine.setNative(true), attrs: { 'data-testid': 'video-native' } },
    ...(eink
      ? []
      : ([{ type: 'item', id: 'lights', label: lights ? 'Lights up' : 'Lights down', hint: 'Dims the page round the video (D)', icon: <LineIcon name="lights" size={16} />, onSelect: () => useVideoLayout.getState().toggleLights() }] as MenuNode[])),
    { type: 'sep' },
    ...(phone
      ? []
      : ([
          { type: 'label', label: 'Layout' },
          { type: 'item', id: 'theater', label: 'Theater', hint: 'The video spans the stage', checked: layout === 'theater', onSelect: () => useVideoLayout.getState().setLayout('theater') },
          { type: 'item', id: 'default', label: 'Default', hint: 'Chapters and Next beside the video', checked: layout === 'default', onSelect: () => useVideoLayout.getState().setLayout('default') },
          { type: 'sep' },
        ] as MenuNode[])),
    ...(entry.feed_id ? ([{ type: 'item', id: 'channel', label: `Go to ${feedTitle || 'the channel'}`, icon: <ChannelAvatar artwork={feed?.artwork_url} feedId={entry.feed_id} size={16} />, onSelect: openChannel }] as MenuNode[]) : []),
  ];
  const openMenu = () => {
    const r = moreRef.current?.getBoundingClientRect();
    setMenu(r ? { x: r.right - 284, y: r.bottom + 6, opener: moreRef.current } : { x: 200, y: 200, opener: moreRef.current });
  };

  const bar = phone ? null : (
    <div data-docked-bar data-testid="stage-bar" className="lh-dock wt-vbar">
      <button type="button" className="lh-tool" aria-label="Back" title="Back (Esc)" onClick={back}>
        <LineIcon name="back" size={18} />
      </button>
      <span className="lh-dock-count wt-crumb" data-testid="stage-count">
        <button type="button" className="wt-crumb-link" onClick={back}>
          {originName}
        </button>
        {originName === feedTitle ? null : (
          <>
            <span aria-hidden="true"> › </span>
            <button type="button" className="wt-crumb-link" onClick={openChannel}>
              {feedTitle}
            </button>
          </>
        )}
      </span>
      <span style={{ flex: 1 }} />
      <LightsButton />
    </div>
  );

  const chapterList =
    chapters.length > 0 ? (
      <section className="wt-vsec" aria-label="Chapters">
        <h3 className="wt-sec">
          Chapters <span className="wt-sec-n">{chapters.length}</span>
        </h3>
        <div className="wt-chapters" role="list">
          {chapters.map((c, i) => (
            <button key={c.t} type="button" role="listitem" className="wt-ch" data-state={i === chapterIndex ? 'on' : i < chapterIndex ? 'done' : undefined} aria-current={i === chapterIndex ? 'true' : undefined} onClick={() => seek(c.t)}>
              <span className="wt-ch-t">{clock(c.t)}</span>
              <span className="wt-ch-title">{c.title}</span>
            </button>
          ))}
        </div>
      </section>
    ) : null;

  const nextList =
    upcoming.length > 0 ? (
      <section className="wt-vsec" aria-label="Next in Watch later">
        <h3 className="wt-sec">Next in Watch later</h3>
        {upcoming.map((item) => (
          <button key={item.id} type="button" className="wt-next" onClick={() => item.entry && openVideo(item.entry)}>
            <span className="wt-next-th">
              {item.entry ? <Thumb src={item.entry.image_url} seed={item.entry.feed_id} entryId={item.entry.id} px={160} /> : null}
              {item.entry?.duration ? <span className="wt-dur">{clock(item.entry.duration)}</span> : null}
            </span>
            <span className="wt-next-text">
              <span className="wt-next-title">{item.entry ? <NextTitle title={item.entry.title} /> : null}</span>
              <span className="wt-meta">{item.entry?.feed?.title}</span>
            </span>
          </button>
        ))}
      </section>
    ) : null;

  return (
    <>
      {bar}
      <div ref={bodyRef} className="wt-vbody" data-layout={phone ? 'phone' : layout} data-testid="watch-video" data-listen-only={listenOnly || undefined}>
        <div className="wt-theater">
          <div className="wt-frame" data-video-slot="stage" data-testid="video-stage" data-docked={ytCaptions || undefined}>
            <VideoAmbient key={entryId} entryId={entryId} />
            {live?.id !== entryId ? (
              <button
                type="button"
                className="wt-frame-poster"
                style={entry.image_url ? ({ '--wt-poster': `url("${entry.image_url.replace(/["\\\n]/g, '')}")` } as React.CSSProperties) : undefined}
                onClick={resume}
                aria-label={parkedAt ? `Play from ${clock(parkedAt)}` : 'Play'}
                data-testid="video-poster"
              >
                <span className="wt-frame-play" aria-hidden="true">
                  <LineIcon name="playsolid" size={26} inherit />
                </span>
                {parkedAt ? <span className="wt-frame-note">Paused at {clock(parkedAt)}</span> : null}
              </button>
            ) : listenOnly ? (
              <div className="wt-frame-off">
                <LineIcon name="listen" size={22} />
                <span>Listening only. The picture is off.</span>
                <button type="button" className="lh-tool wt-pill" onClick={() => videoEngine.setListenOnly(false)}>
                  Show video
                </button>
              </div>
            ) : null}
          </div>
        </div>
        {lockNote ? (
          <p className="wt-lock" role="note" data-testid="lock-note">
            Videos pause when your phone locks. That is a limit of YouTube&rsquo;s player, not a setting.
            <button type="button" onClick={dismissLockNote}>
              Got it
            </button>
          </p>
        ) : null}
        <header className="wt-vinfo">
          <h2 className="wt-vtitle" title={title.original ? `Original title: ${title.original}` : undefined}>
            {title.text}
          </h2>
          <div className="wt-chanrow">
            <button type="button" className="wt-chanlink" onClick={openChannel} title={`Go to ${feedTitle}`}>
              <ChannelAvatar artwork={feed?.artwork_url} feedId={entry.feed_id} size={38} />
              <span className="wt-chanlink-text">
                <b>{feedTitle}</b>
                <span>{[when, minutes].filter(Boolean).join(' · ')}</span>
              </span>
            </button>
            <span className="wt-chanrow-acts">
              {unfollowed ? (
                <button type="button" className="lh-tool wt-pill wt-ink" onClick={() => void followChannelNow()} disabled={following} aria-label={`Follow ${feedTitle}`} data-testid="video-follow">
                  <LineIcon name="follow" size={14} inherit />
                  {following ? 'Following…' : 'Follow channel'}
                </button>
              ) : null}
              <button type="button" className="lh-tool wt-pill" aria-pressed={!!queued} onClick={toggleLater} data-testid="video-later">
                <LineIcon name={queued ? 'check' : 'upnext'} size={14} inherit />
                {queued ? 'In Watch later' : 'Watch later'}
              </button>
              {phone ? null : (
                <button type="button" className="lh-tool wt-pill" aria-pressed={listenOnly} onClick={() => videoEngine.setListenOnly(!listenOnly)} title="Hide the picture and keep the sound" data-testid="listen-only">
                  <LineIcon name="listen" size={14} inherit />
                  Listen only
                </button>
              )}
              <a className="lh-tool wt-pill" href={entry.url} target="_blank" rel="noopener noreferrer">
                Open on YouTube ↗
              </a>
              <button ref={moreRef} type="button" className="lh-tool wt-icon wt-more" aria-label="More" aria-haspopup="menu" aria-expanded={!!menu} title="More" onClick={() => (menu ? setMenu(null) : openMenu())} data-testid="video-more">
                <LineIcon name="more" size={18} />
              </button>
            </span>
          </div>
        </header>
        <div className="wt-vcols">
          <div className="wt-vleft">
            <Description html={html} meta={descMeta} onSeek={seek} />
            {phone ? chapterList : null}
            {phone ? nextList : null}
            <Comments videoId={videoIdOf(entry)} url={entry.url} />
          </div>
          {phone ? null : (
            <aside className="wt-vside" aria-label="Chapters and next">
              {chapterList}
              {nextList}
              {!chapterList && !nextList ? <p className="wt-quiet wt-side-none">No chapters, and nothing else in Watch later.</p> : null}
            </aside>
          )}
        </div>
      </div>
      {phone ? null : (
        <FootLine
          data-testid="watch-foot"
          left={
            chapter ? (
              <>
                <b>
                  Chapter {chapterIndex + 1} of {chapters.length}
                </b>
                <span>{chapter.title}</span>
              </>
            ) : (
              <b>{feedTitle || 'Video'}</b>
            )
          }
          middle={chapters.length > 1 ? <ChapterBars chapters={chapters} duration={duration} position={position} /> : undefined}
          right={[left && ends != null ? `${left} · ends ${clockOf(ends)}` : left, skippedCount > 0 ? `${skippedCount} ${skippedCount === 1 ? 'sponsor' : 'sponsors'} skipped` : ''].filter(Boolean).join(' · ') || undefined}
        />
      )}
      {menu ? <Menu nodes={nodes} ariaLabel="Video options" x={menu.x} y={menu.y} onClose={() => setMenu(null)} restoreFocus={menu.opener} toggleAnchor={menu.opener} /> : null}
    </>
  );
}

function NextTitle({ title }: { title: string }) {
  return <>{useShownTitle(title).text}</>;
}

/** The foot line's chapter map: one bar per chapter, as wide as the chapter is long, filled up to the playhead. */
function ChapterBars({ chapters, duration, position }: { chapters: { t: number; title: string }[]; duration: number; position: number }) {
  const total = duration || (chapters[chapters.length - 1]?.t ?? 0) + 60;
  return (
    <span className="wt-cbars" aria-hidden="true">
      {chapters.map((c, i) => {
        const end = chapters[i + 1]?.t ?? total;
        const len = Math.max(1, end - c.t);
        const done = Math.max(0, Math.min(1, (position - c.t) / len));
        return (
          <span key={c.t} className="wt-cbar" style={{ flex: len }}>
            <b style={{ width: `${Math.round(done * 100)}%` }} />
          </span>
        );
      })}
    </span>
  );
}
