/**
 * CommentsPanel
 * Displays comments from Hacker News or Reddit: the thread of the overlay and modal readers, and (as CommentThread) the full thread inside the reading panel.
 */
/* eslint-disable react-refresh/only-export-components -- the panel exports its loader helper beside the component; hot reload falls back to a full reload */
import { cleanComment } from '@/lib/sanitize-html';
import { useState } from 'react';
import type { HNComment, RedditComment } from '../../api/comments';
import { Entry } from '../../types/api';
import { formatDistanceToNow } from 'date-fns';
import { LineIcon } from '@/icons/LineIcon';
import { cn } from '@/lib/utils';
import { EmptyState } from '@/components/ui/EmptyState';
import { useDiscussion, type Discussion } from './useDiscussion';

const COMMENT_INDENT_PX = 16;
const COMMENT_INDENT_LARGE_PX = 20;
const MAX_COMMENT_INDENT_LEVEL = 3;
const AUTO_COLLAPSE_DEPTH = 4;

interface CommentsPanelProps {
  entry: Entry;
  className?: string;
}

/** The comment tree of a loaded thread, or the empty state when nobody has commented. `large`: reading-size text, for the wide discussion panel. */
export function CommentThread({ data, large = false }: { data: Discussion; large?: boolean }) {
  const empty = (data.source === 'hn' && !data.hn.length) || (data.source === 'reddit' && !data.reddit.length);
  return (
    <>
      {data.source === 'hn' && data.hn.map(comment => (
        <CommentItem key={comment.id} comment={comment} source="hn" large={large} />
      ))}
      {data.source === 'reddit' && data.reddit.map(comment => (
        <CommentItem key={comment.id} comment={comment} source="reddit" large={large} />
      ))}
      {empty && (
        <EmptyState kind="discussion" scene="chairs" title="No discussion yet" testId="empty-discussion" className="my-4">
          Nobody has commented on this story yet.
        </EmptyState>
      )}
    </>
  );
}

export function CommentsPanel({ entry, className }: CommentsPanelProps) {
  const { available, loading, error, data } = useDiscussion(entry);

  if (!available) {
    return (
      <div className={cn("bg-[var(--color-surface-base)] p-4", className)}>
        <EmptyState kind="discussion" scene="chairs" title="No discussion yet" testId="empty-discussion">
          This story has no discussion thread to show.
        </EmptyState>
      </div>
    );
  }

  if (loading) {
    return (
      <div className={cn("bg-[var(--color-surface-base)] p-6 flex items-center justify-center min-h-[200px]", className)}>
        <LineIcon name="spinner" className="w-8 h-8 animate-spin text-[var(--color-accent-fg)]" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className={cn("bg-[var(--color-surface-base)] p-6 text-center", className)}>
        <p className="text-red-500">{error ?? 'Failed to load comments'}</p>
      </div>
    );
  }

  return (
    <div className={cn("bg-[var(--color-surface-base)] flex flex-col h-full overflow-hidden", className)}>
      {/* Header */}
      <div className="px-4 py-3 pt-4 md:pt-14 border-b border-[var(--color-border-subtle)] flex items-center gap-2 flex-shrink-0">
        {data.source === 'hn' && (
          <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-orange-500/10 text-orange-500 text-xs font-medium">
            <LineIcon name="discussion" size={12} />
            Hacker News
          </span>
        )}
        {data.source === 'reddit' && (
          <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-orange-500/10 text-orange-500 text-xs font-medium">
            <LineIcon name="discussion" size={12} />
            Reddit
          </span>
        )}
        <span className="text-sm text-[var(--color-text-tertiary)]">{data.count} comments</span>
      </div>

      {/* Comments list */}
      <div className="flex-1 overflow-y-auto">
        <div className="p-4">
          <CommentThread data={data} />
        </div>
      </div>
    </div>
  );
}

/** Decode HTML entities from Reddit. Parsed in an inert document: a detached textarea's innerHTML would run an <img onerror> that closes the textarea first. */
export const decodeHtml = (html: string) => {
  if (!html) return '';
  return new DOMParser().parseFromString(`<!doctype html><body>${html.replace(/</g, '&lt;')}`, 'text/html').body.textContent ?? '';
};

/** Unified comment item for HN and Reddit */
function CommentItem({ comment, source, large = false }: {
  comment: HNComment | RedditComment;
  source: 'hn' | 'reddit';
  large?: boolean;
}) {
  const isHN = source === 'hn';
  const hn = isHN ? comment as HNComment : null;
  const reddit = !isHN ? comment as RedditComment : null;
  
  const author = hn?.by || reddit?.author || '[deleted]';
  const timestamp = (hn?.time || reddit?.created_utc || 0) * 1000;
  const timeAgo = formatDistanceToNow(timestamp, { addSuffix: true });
  const html = hn ? hn.text : decodeHtml(reddit?.body_html ?? '');
  const children = hn?.children || reddit?.replies || [];
  const depth = hn?.depth ?? reddit?.depth ?? 0;
  const indentLevel = Math.min(depth, MAX_COMMENT_INDENT_LEVEL);
  const [collapsed, setCollapsed] = useState(() => depth >= AUTO_COLLAPSE_DEPTH);
  
  // Author styling
  const authorClass = cn("text-xs font-medium", 
    reddit?.is_submitter ? "text-blue-500" 
    : reddit?.distinguished === 'moderator' ? "text-green-500" 
    : "text-orange-500"
  );
  
  return (
    <div className="min-w-0 overflow-x-hidden" style={{ marginLeft: indentLevel * (large ? COMMENT_INDENT_LARGE_PX : COMMENT_INDENT_PX), marginBottom: large ? 18 : 12 }}>
      <div className="flex min-w-0 items-center gap-2 mb-1 cursor-pointer" onClick={() => setCollapsed(!collapsed)}>
        {collapsed ? <LineIcon name="chevright" size={14} className="text-[var(--color-text-tertiary)]" /> 
                   : <LineIcon name="chevdown" size={14} className="text-[var(--color-text-tertiary)]" />}
        <span className={cn(authorClass, "min-w-0 truncate")}>
          {author}
          {reddit?.is_submitter && ' (OP)'}
          {reddit?.distinguished === 'moderator' && ' [MOD]'}
        </span>
        {reddit && <span className="text-xs text-[var(--color-text-tertiary)]">{reddit.score} pts •</span>}
        <span className="text-xs text-[var(--color-text-tertiary)]">{timeAgo}</span>
        {depth >= AUTO_COLLAPSE_DEPTH && children.length > 0 && (
          <span className="ml-auto text-xs text-[var(--color-text-tertiary)] whitespace-nowrap">
            {children.length} repl{children.length === 1 ? 'y' : 'ies'}
          </span>
        )}
      </div>
      {!collapsed && (
        <>
          <div className={cn("min-w-0 overflow-x-hidden break-words pl-5 text-[var(--color-text-primary)] [&_a]:break-all [&_a]:text-[var(--color-accent-fg)] [&_a]:underline [&_p]:mb-2 [&_pre]:max-w-full [&_pre]:overflow-x-hidden [&_pre]:whitespace-pre-wrap [&_pre]:break-words [&_pre]:bg-[var(--color-surface-inset)] [&_pre]:p-2 [&_pre]:rounded [&_code]:break-words [&_code]:text-sm", large ? "text-[15.5px] leading-[1.6]" : "text-sm leading-relaxed")}
            dangerouslySetInnerHTML={{ __html: cleanComment(html) }}
          />
          {children.length > 0 && (
            <div className="mt-2 min-w-0 overflow-x-hidden">
              {children.map((child: HNComment | RedditComment) => (
                <CommentItem key={child.id} comment={child} source={source} large={large} />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
