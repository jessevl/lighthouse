/**
 * @file WatchSearch.tsx
 * @description Watch's Search YouTube page: one field, YouTube's own results through the server (no key; cached; a failure says so and offers Try again), channels first with Follow in a click, then videos as tiles. A video opens on the video page and plays without following anything (the server keeps it under a quiet source, so its place is saved and it can go to Watch later); its channel offers Follow there. A skeleton shows within the first frame of a search; arrows and Enter move through the results like the New grid.
 * Used by: WatchView.
 */
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { api } from '@/api/client';
import { StageBar } from '@/components/shell/StageBar';
import { FootLine } from '@/components/ui/FootLine';
import { EmptyState } from '@/components/ui/EmptyState';
import { LineIcon } from '@/icons/LineIcon';
import { clock } from '@/lib/youtube/format';
import { channelIdOfFeedUrl, followChannel } from '@/lib/youtube/follow';
import { useFeedsStore } from '@/stores/feeds';
import { useMediaStore } from '@/stores/media';
import { useToastsStore } from '@/stores/toasts';
import type { YouTubeChannelResult, YouTubeSearchResult, YouTubeVideoResult } from '@/types/api';
import { openVideo } from './open-video';
import { ChannelAvatar, Thumb } from './Thumb';

const say = (message: string) => useToastsStore.getState().push({ message, durationMs: 3500 });

type Status = 'idle' | 'loading' | 'done' | 'down';

function ChannelRow({ channel }: { channel: YouTubeChannelResult }) {
  const followed = useFeedsStore((s) => s.feeds.some((f) => f.source_type !== 'opened' && channelIdOfFeedUrl(f.feed_url) === channel.channel_id));
  const [busy, setBusy] = useState(false);
  const follow = async () => {
    if (busy || followed) return;
    setBusy(true);
    try {
      await followChannel(channel.channel_id);
      say(`Following ${channel.title}`);
    } catch {
      say(`Could not follow ${channel.title}`);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="wt-srch-ch" data-testid="yt-channel">
      <ChannelAvatar artwork={channel.avatar} feedId={channel.channel_id} size={48} own={false} />
      <span className="wt-chrow-text">
        <span className="wt-chrow-title">{channel.title}</span>
        <span className="wt-chrow-desc">{[channel.handle, channel.subscribers].filter(Boolean).join(' · ')}</span>
      </span>
      <button type="button" className={`lh-tool wt-pill${followed ? '' : ' wt-ink'}`} onClick={() => void follow()} disabled={busy || followed} aria-label={followed ? `Following ${channel.title}` : `Follow ${channel.title}`} data-testid="yt-follow">
        {followed ? 'Following' : busy ? 'Following…' : 'Follow'}
      </button>
    </div>
  );
}

function ResultTile({ video, avatar, opening, onOpen, onKey }: { video: YouTubeVideoResult; avatar?: string; opening: boolean; onOpen: (v: YouTubeVideoResult) => void; onKey: (e: KeyboardEvent, v: YouTubeVideoResult) => void }) {
  void avatar;
  const notes = [video.channel_title, video.published, video.views].filter(Boolean);
  return (
    <div className="wt-tile" data-testid="yt-video" data-video-id={video.video_id} data-opening={opening || undefined} onKeyDown={(e) => onKey(e, video)}>
      <button type="button" className="wt-open" onClick={() => onOpen(video)} aria-label={`${video.title}, ${video.channel_title}`} title={video.title} aria-busy={opening}>
        <span className="wt-th">
          <Thumb src={video.thumbnail} seed={video.channel_id} />
          {video.live ? <span className="wt-dur">Live</span> : video.duration ? <span className="wt-dur">{clock(video.duration)}</span> : null}
        </span>
        <span className="wt-text">
          <span className="wt-text-main">
            <span className="wt-title">{video.title}</span>
            <span className="wt-meta">
              {notes.map((n, i) => (
                <span key={n} className={i === 0 ? 'wt-chan' : 'wt-note'}>
                  {i > 0 ? <span aria-hidden="true">· </span> : null}
                  {n}
                </span>
              ))}
            </span>
          </span>
        </span>
      </button>
    </div>
  );
}

export function WatchSearch({ phone, initialQuery }: { phone: boolean; initialQuery?: string }) {
  const setView = useMediaStore((s) => s.setWatchView);
  const [text, setText] = useState(initialQuery ?? '');
  const [status, setStatus] = useState<Status>('idle');
  const [result, setResult] = useState<YouTubeSearchResult | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const run = useCallback((q: string) => {
    const query = q.trim();
    abortRef.current?.abort();
    if (!query) {
      setStatus('idle');
      setResult(null);
      return;
    }
    const ctl = new AbortController();
    abortRef.current = ctl;
    setStatus('loading');
    api
      .searchYouTube(query, ctl.signal)
      .then((res) => {
        if (ctl.signal.aborted) return;
        setResult(res);
        setStatus(res.unavailable ? 'down' : 'done');
      })
      .catch(() => {
        if (!ctl.signal.aborted) setStatus('down');
      });
  }, []);

  useEffect(() => {
    inputRef.current?.focus();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a fetch effect: the page opens with the search it was given
    if (initialQuery) run(initialQuery);
    return () => abortRef.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once for the query the page opened with
  }, []);

  const submit = () => {
    setView({ name: 'search', query: text.trim() || undefined });
    run(text);
  };

  const open = async (video: YouTubeVideoResult) => {
    if (opening) return;
    setOpening(video.video_id);
    try {
      const channel = result?.channels.find((c) => c.channel_id === video.channel_id);
      const entry = await api.openYouTubeVideo(video, channel?.avatar);
      openVideo(entry);
    } catch {
      say('Could not open that video');
    } finally {
      setOpening(null);
    }
  };

  const move = (e: KeyboardEvent, video: YouTubeVideoResult) => {
    const tiles = Array.from(bodyRef.current?.querySelectorAll<HTMLElement>('[data-testid="yt-video"] .wt-open') ?? []);
    const at = (result?.videos ?? []).findIndex((v) => v.video_id === video.video_id);
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowDown' ? 3 : e.key === 'ArrowUp' ? -3 : 0;
    if (!step || e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    tiles[Math.max(0, Math.min(tiles.length - 1, at + step))]?.focus();
  };

  const field = (
    <form
      className="wt-srch-form"
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <LineIcon name="search" size={16} inherit aria-hidden="true" />
      <input ref={inputRef} type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Search YouTube" aria-label="Search YouTube" enterKeyHint="search" data-testid="yt-search-input" />
      <button type="submit" className="lh-tool wt-pill wt-ink" disabled={!text.trim()}>
        Search
      </button>
    </form>
  );
  const videos = result?.videos ?? [];
  const channels = result?.channels ?? [];

  return (
    <>
      {phone ? null : <StageBar icon={<LineIcon name="discover" size={20} />} title="Search YouTube" onBack={() => setView({ name: 'new' })} />}
      <div className="wt-body" ref={bodyRef} data-testid="watch-search">
        {field}
        {status === 'loading' ? (
          <div className="wt-grid" aria-busy="true" aria-label="Searching" data-testid="yt-skeleton">
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="wt-tile wt-skel" aria-hidden="true">
                <span className="wt-th" />
                <span className="wt-skel-line" />
                <span className="wt-skel-line wt-skel-short" />
              </div>
            ))}
          </div>
        ) : null}
        {status === 'idle' ? (
          <div className="wt-srch-empty">
            <EmptyState kind="search" size="full" title="Search YouTube" testId="yt-search-idle" className="w-full max-w-sm">
              Search YouTube's own catalogue. A video opens here and plays without following its channel; Follow is one click.
            </EmptyState>
          </div>
        ) : null}
        {status === 'down' ? (
          <p className="wt-quiet" role="status">
            YouTube did not answer.{' '}
            <button type="button" className="wt-desc-more" onClick={() => run(text)}>
              Try again
            </button>
          </p>
        ) : null}
        {status === 'done' && videos.length === 0 && channels.length === 0 ? <p className="wt-quiet">Nothing found for “{text.trim()}”.</p> : null}
        {status === 'done' && channels.length > 0 ? (
          <section aria-label="Channels">
            <h3 className="wt-dayhead">Channels</h3>
            {channels.slice(0, 3).map((c) => (
              <ChannelRow key={c.channel_id} channel={c} />
            ))}
          </section>
        ) : null}
        {status === 'done' && videos.length > 0 ? (
          <section aria-label="Videos">
            <h3 className="wt-dayhead">
              Videos <span className="wt-dayhead-n">{videos.length}</span>
            </h3>
            <div className="wt-grid">
              {videos.map((v) => (
                <ResultTile key={v.video_id} video={v} opening={opening === v.video_id} onOpen={(x) => void open(x)} onKey={move} />
              ))}
            </div>
          </section>
        ) : null}
      </div>
      {phone ? null : <FootLine left={<b>Search YouTube</b>} middle={<span>Enter searches; arrows move; Enter opens.</span>} />}
    </>
  );
}
