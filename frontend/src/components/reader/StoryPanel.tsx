/**
 * @file StoryPanel.tsx
 * @description The story panel in the shell's side panel slot, apart from the reading settings: "This story" (feed, published, full text) and the Discussion with its top comment, the full thread opening in the panel's own scroll. Titled "Discussion" when it was opened from the Discussion button. On the full view it floats as a card, on the phone it is a sheet (ArticleReader).
 * Used by: ArticleReader (pushes it into the side panel slot), StorySheets.
 */
/* eslint-disable react-refresh/only-export-components -- the panel exports its opener beside the component; hot reload falls back to a full reload */
import { cleanComment } from '@/lib/sanitize-html';
import { useEffect, useRef, useState } from 'react';
import { LineIcon, type LineName } from '@/icons/LineIcon';
import { EmptyState } from '@/components/ui/EmptyState';
import { CommentThread, decodeHtml } from '@/components/entries/CommentsPanel';
import { discussionUrl, SOURCE_LABEL, useDiscussion } from '@/components/entries/useDiscussion';
import { countWords, formatPublished, fullTextLabel, selectTopComment, storyPanelTitle, type StoryFocus } from '@/lib/reader-panel';
import { stripHtml } from '@/lib/utils';
import { useSettingsStore } from '@/stores/settings';
import type { Entry } from '@/types/api';
import './reading-panel.css';

/** The `id` the panel registers with the shell's side panel slot. */
export const STORY_PANEL_ID = 'story';

interface StoryPanelProps {
  entry: Entry;
  /** The text on show (the full article once reader view loaded it), for the word count. */
  content: string;
  readerLoaded: boolean;
  /** Which part to scroll to when it opens or is asked for again. */
  focus: StoryFocus | null;
  focusNonce: number;
  onClose: () => void;
}

function Prop({ icon, label, children }: { icon: LineName; label: string; children: string }) {
  return (
    <div className="lh-prop">
      <LineIcon name={icon} size={18} />
      <span className="lb">{label}</span>
      <span>{children}</span>
    </div>
  );
}

export function StoryPanel({ entry, content, readerLoaded, focus, focusNonce, onClose }: StoryPanelProps) {
  const einkMode = useSettingsStore((s) => s.einkMode);
  const [showThread, setShowThread] = useState(false);
  const discussionRef = useRef<HTMLElement>(null);
  const detailsRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!focus) return;
    const target = focus === 'discussion' ? discussionRef.current : detailsRef.current;
    const smooth = !einkMode && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    target?.scrollIntoView?.({ block: 'start', behavior: smooth ? 'smooth' : 'auto' });
  }, [focus, focusNonce, einkMode]);

  // A new story starts with the thread closed (adjusted during render rather than in an effect).
  const [threadEntryId, setThreadEntryId] = useState(entry.id);
  if (threadEntryId !== entry.id) {
    setThreadEntryId(entry.id);
    setShowThread(false);
  }

  const discussion = useDiscussion(entry);
  const top = discussion.data ? selectTopComment(discussion.data.source, discussion.data.hn, discussion.data.reddit, decodeHtml) : null;
  const words = countWords(stripHtml(content));
  const folder = entry.feed?.category?.title;
  // Opened from Discussion: the panel is wide and the thread is the whole of it, at reading size.
  const threadFirst = focus === 'discussion';
  const threadUrl = discussionUrl(entry);

  return (
    <div className="lh-reading" data-testid="story-panel">
      <div className="lh-side-head">
        <h2 className="lh-panel-title">{storyPanelTitle(focus)}</h2>
        <button type="button" className="lh-tb" aria-label="Close panel" title="Close panel" onClick={onClose} data-testid="panel-close">
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
            <path d="M6 6l12 12M18 6 6 18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </div>

      <div className="lh-panel-body">
        {threadFirst ? null : (
          <section ref={detailsRef} aria-label="This story" className="lh-ps">
            <div className="lh-rk">This story</div>
            <Prop icon="feeds" label="Feed">{[entry.feed?.title, folder].filter(Boolean).join(' · ')}</Prop>
            <Prop icon="recent" label="Published">{[formatPublished(entry.published_at), words ? `${words.toLocaleString('en-GB')} words` : ''].filter(Boolean).join(' · ')}</Prop>
            <Prop icon="readerview" label="Full text">{fullTextLabel(entry.feed?.content_fetch_policy, readerLoaded)}</Prop>
          </section>
        )}

        <section ref={discussionRef} aria-label="Discussion" className="lh-ps lh-discussion" data-thread-first={threadFirst ? 'true' : undefined}>
          <div className="lh-rk lh-rk-row">
            {threadFirst ? <span className="lh-thread-title">{discussion.data?.storyTitle || entry.title}</span> : 'Discussion'}
            {discussion.data ? <span className="lh-rk-note">{SOURCE_LABEL[discussion.data.source]} · {discussion.data.count}</span> : null}
            {threadFirst && threadUrl && discussion.data ? (
              <a className="lh-thread-open" href={threadUrl} target="_blank" rel="noopener noreferrer" data-testid="open-thread">
                Open on {SOURCE_LABEL[discussion.data.source]}
                <LineIcon name="opentab" size={14} inherit />
              </a>
            ) : null}
          </div>
          {!discussion.available ? (
            <EmptyState kind="discussion" scene="chairs" title="No discussion yet" testId="empty-discussion">
              This story has no discussion thread to show.
            </EmptyState>
          ) : discussion.loading ? (
            <p className="lh-quiet">Loading the discussion…</p>
          ) : discussion.error || !discussion.data ? (
            <p className="lh-quiet">{discussion.error ?? 'The discussion did not load.'}</p>
          ) : threadFirst ? (
            <div className="lh-thread lh-thread-full" data-testid="comment-thread">
              <CommentThread data={discussion.data} large />
            </div>
          ) : top ? (
            <>
              <div className="lh-cm" data-testid="top-comment">
                <b>{top.author}</b>
                {top.points !== null ? <span className="lh-cm-pts"> · {top.points} points</span> : null}
                <div className="lh-cm-text" dangerouslySetInnerHTML={{ __html: cleanComment(top.html) }} />
              </div>
              <button type="button" className="lh-more" aria-expanded={showThread} onClick={() => setShowThread((v) => !v)} data-testid="show-all-comments">
                {showThread ? 'Hide the thread' : `Show all ${discussion.data.count} comments`}
              </button>
              {showThread ? (
                <div className="lh-thread" data-testid="comment-thread">
                  <CommentThread data={discussion.data} />
                </div>
              ) : null}
            </>
          ) : (
            <EmptyState kind="discussion" scene="chairs" title="No discussion yet" testId="empty-discussion">
              Nobody has commented on this story yet.
            </EmptyState>
          )}
        </section>
      </div>
    </div>
  );
}
