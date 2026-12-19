/**
 * @file Comments.tsx
 * @description A video's top YouTube comments on the video page, read through the API (`GET /v1/youtube/:videoId/comments`, YouTube's own web endpoints, no account). They load when the block scrolls into view, 20 at a time with Show more. Each has the author's picture and name, when, the likes, and the text with links and timestamps that seek the video; the pinned comment and the channel's own are marked. When YouTube gives nothing, a calm line says so with a link to YouTube.
 * Used by: VideoPage.
 */
/* eslint-disable react-refresh/only-export-components -- compactCount is shared with the video page and kept with the thread */
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '@/api/client';
import { HUE_NAMES, hueVar } from '@frameer/lib/hues';
import { LineIcon } from '@/icons/LineIcon';
import { videoEngine } from '@/lib/youtube/engine';
import type { YouTubeComment } from '@/types/api';
import { commentHtml } from './description';

/** Comments longer than this start folded to a few lines. */
const LONG = 360;

/** 1200 → "1.2K", 3000000 → "3M". */
export function compactCount(n: number): string {
  if (n < 1000) return String(n);
  const [div, unit] = n >= 1e9 ? [1e9, 'B'] : n >= 1e6 ? [1e6, 'M'] : [1e3, 'K'];
  const v = n / div;
  return `${v >= 10 ? Math.round(v) : Math.round(v * 10) / 10}${unit}`;
}

/** A steady hue for an author without a picture. */
const hueOf = (s: string) => HUE_NAMES[[...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % HUE_NAMES.length];

function Avatar({ comment }: { comment: YouTubeComment }) {
  const [failed, setFailed] = useState(false);
  if (comment.avatar_url && !failed) {
    return <img className="wt-cm-av" src={comment.avatar_url} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)} />;
  }
  const hue = hueOf(comment.author || '?');
  return (
    <span className="wt-cm-av wt-cm-av-none" style={{ background: hueVar(hue, 'fill'), color: hueVar(hue, 'ink') }} aria-hidden="true">
      {(comment.author.replace(/^@/, '')[0] ?? '?').toUpperCase()}
    </span>
  );
}

function CommentRow({ comment, onSeek }: { comment: YouTubeComment; onSeek: (sec: number) => void }) {
  const html = useMemo(() => commentHtml(comment.text), [comment.text]);
  const long = comment.text.length > LONG || comment.text.split('\n').length > 6;
  const [open, setOpen] = useState(false);
  const onClick = (e: React.MouseEvent) => {
    const a = (e.target as HTMLElement).closest<HTMLAnchorElement>('a[data-seek]');
    if (!a) return;
    e.preventDefault();
    onSeek(Number(a.dataset.seek));
  };
  return (
    <li className="wt-cm" data-pinned={comment.pinned || undefined} data-testid="comment">
      <Avatar comment={comment} />
      <div className="wt-cm-body">
        {comment.pinned ? (
          <span className="wt-cm-pin">
            <LineIcon name="pin" size={12} />
            Pinned
          </span>
        ) : null}
        <span className="wt-cm-head">
          <b className={comment.is_creator ? 'wt-cm-creator' : undefined} title={comment.is_creator ? 'The channel' : undefined}>
            {comment.author || 'Someone'}
          </b>
          {comment.published ? <span>{comment.published}</span> : null}
        </span>
        <div className="wt-cm-text" data-folded={long && !open ? 'true' : undefined} onClick={onClick} dangerouslySetInnerHTML={{ __html: html }} />
        {long ? (
          <button type="button" className="wt-cm-more" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
            {open ? 'Show less' : 'Read more'}
          </button>
        ) : null}
        <span className="wt-cm-foot">
          {comment.likes > 0 ? (
            <span title={`${comment.likes.toLocaleString('en-GB')} likes`}>
              <LineIcon name="heart" size={12} />
              {compactCount(comment.likes)}
            </span>
          ) : null}
          {comment.reply_count > 0 ? <span>{comment.reply_count === 1 ? '1 reply' : `${compactCount(comment.reply_count)} replies`}</span> : null}
        </span>
      </div>
    </li>
  );
}

/** How long a comments block that came near the screen waits before it asks for its comments. */
const COMMENTS_DELAY_MS = 400;

type Load = { state: 'idle' } | { state: 'loading' } | { state: 'ready'; comments: YouTubeComment[]; next: string | null; count?: string; more: boolean } | { state: 'none' };

export function Comments({ videoId, url }: { videoId: string | null; url?: string }) {
  const ref = useRef<HTMLElement>(null);
  const [seen, setSeen] = useState(typeof IntersectionObserver === 'undefined');
  const [load, setLoad] = useState<Load>({ state: 'idle' });

  // Lazily: only once the block comes near the screen.
  const [seenVideoId, setSeenVideoId] = useState(videoId);
  if (seenVideoId !== videoId) {
    setSeenVideoId(videoId);
    setLoad({ state: 'idle' });
    setSeen(typeof IntersectionObserver === 'undefined');
  }
  useEffect(() => {
    const el = ref.current;
    if (seen || !el) return;
    const io = new IntersectionObserver((items) => {
      if (items.some((i) => i.isIntersecting)) {
        setSeen(true);
        io.disconnect();
      }
    }, { rootMargin: '300px' });
    io.observe(el);
    return () => io.disconnect();
  }, [seen, videoId]);

  useEffect(() => {
    if (!seen || !videoId) return;
    const ctl = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a fetch effect: the thread reads 'loading' as the request starts
    setLoad({ state: 'loading' });
    // The request waits a moment after the block comes near: a layout switch (Theater, Default) that brings it into view does not also start a request and draw twenty comments in the same moment as the switch.
    const start = window.setTimeout(() => {
      api
        .getYouTubeComments(videoId, null, ctl.signal)
        .then((page) => {
          if (page.unavailable || page.comments.length === 0) setLoad({ state: 'none' });
          else setLoad({ state: 'ready', comments: page.comments, next: page.next, count: page.count, more: false });
        })
        .catch(() => !ctl.signal.aborted && setLoad({ state: 'none' }));
    }, COMMENTS_DELAY_MS);
    return () => {
      window.clearTimeout(start);
      ctl.abort();
    };
  }, [seen, videoId]);

  const showMore = () => {
    if (load.state !== 'ready' || !load.next || load.more || !videoId) return;
    const before = load;
    setLoad({ ...before, more: true });
    api
      .getYouTubeComments(videoId, before.next)
      .then((page) => {
        const known = new Set(before.comments.map((c) => c.id));
        setLoad({ ...before, comments: [...before.comments, ...page.comments.filter((c) => !known.has(c.id))], next: page.unavailable ? null : page.next, more: false });
      })
      .catch(() => setLoad({ ...before, more: false }));
  };

  const seek = (sec: number) => {
    videoEngine.seek(sec);
    videoEngine.play();
    document.querySelector('[data-video-slot="stage"]')?.scrollIntoView({ block: 'nearest', behavior: 'auto' });
  };

  return (
    <section ref={ref} className="wt-comments" aria-label="Comments" data-testid="video-comments" aria-busy={load.state === 'loading' || undefined}>
      <h3 className="wt-cm-title">
        Comments
        {load.state === 'ready' && load.count ? <span className="wt-cm-count">{load.count}</span> : null}
        {load.state === 'ready' ? <span className="wt-cm-sort">Top comments</span> : null}
      </h3>
      {load.state === 'none' ? (
        <p className="wt-quiet wt-cm-none" data-testid="comments-unavailable">
          Comments aren&rsquo;t available for this video.{' '}
          {url ? (
            <a href={url} target="_blank" rel="noopener noreferrer">
              Open on YouTube ↗
            </a>
          ) : null}
        </p>
      ) : null}
      {load.state === 'idle' || load.state === 'loading' ? (
        <ul className="wt-cm-list" aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <li key={i} className="wt-cm wt-cm-ghost">
              <span className="wt-cm-av" />
              <span className="wt-cm-body">
                <i style={{ width: '28%' }} />
                <i style={{ width: '86%' }} />
                <i style={{ width: '64%' }} />
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {load.state === 'ready' ? (
        <>
          <ul className="wt-cm-list">
            {load.comments.map((c) => (
              <CommentRow key={c.id} comment={c} onSeek={seek} />
            ))}
          </ul>
          {load.next ? (
            <button type="button" className="lh-tool wt-pill wt-cm-showmore" onClick={showMore} disabled={load.more} data-testid="comments-more">
              {load.more ? 'Loading…' : 'Show more'}
            </button>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
