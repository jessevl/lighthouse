/**
 * @file EndPage.tsx
 * @description The last page of Today, its colophon: the coast on the left (on a phone, on top) and the words on the right. The coast is the app's lighthouse on its island, lit for the edition; its beam follows the pointer, clouds drift, a gull crosses now and then, and each story held for tomorrow waits as a boat at the jetty (components/pictures/scenes/coast). Then a title line in Literata ("Tuesday 27 October · Morning edition"), the line under it (stories and feeds, what you read, the next edition; lib/edition/colophon), then "Mark the other N read" (one PUT, with Undo) or "Leave them" (back to the cover), a quiet "Make a new edition" (`edition-new-end`, on today's edition only; it binds the unread stories now on top of the day's), tomorrow's bind time, and the reading week as seven stacks of paper. On a past issue it tallies that issue and names its date. An ending, not a wall.
 * The pictures are decoration: what they show is said in the words beside them (the held count is in the note).
 * Turning pages never marked anything read: only opening a story did, and that is what is tallied here.
 * Used by: EditionView.
 */
import { useMemo } from 'react';
import { useEffectiveOfflineState } from '@/hooks/useEffectiveOfflineState';
import { CoastPicture, WeekPicture } from '@/components/pictures/LazyPictures';
import { colophonLine, colophonTitle } from '@/lib/edition/colophon';
import { heldBoats } from '@/lib/pictures/coastBoats';
import { weekStacks } from '@/lib/pictures/weekStacks';
import { formatActive, formatCounts, useReadingWeek } from '@/lib/reading-week';
import { nextBindTime, useEditionStore } from '@/stores/edition';
import { defaultHue, useHuesStore } from '@/stores/hues';

export function EndPage({ onOpenAll }: { onOpenAll?: () => void }) {
  const binding = useEditionStore((s) => s.binding);
  const readIds = useEditionStore((s) => s.readIds);
  const newCount = useEditionStore((s) => s.newCount);
  const markRest = useEditionStore((s) => s.markRest);
  const home = useEditionStore((s) => s.home);
  const issue = useEditionStore((s) => s.issue);
  const bindManual = useEditionStore((s) => s.bindManual);
  const { effectiveOffline } = useEffectiveOfflineState();
  const week = useReadingWeek();
  const feedHues = useHuesStore((s) => s.feedHues);

  // Stories held for tomorrow (today's edition only) wait as boats, in their feed's hue.
  const heldForTomorrow = useEditionStore((s) => s.meta?.heldForTomorrow);
  const held = useMemo(() => {
    if (issue || !binding || !heldForTomorrow) return [];
    return heldBoats(heldForTomorrow, (feed) => feedHues[feed] ?? defaultHue(feed));
  }, [issue, binding, heldForTomorrow, feedHues]);
  const stacks = useMemo(() => weekStacks(week.bars), [week.bars]);

  const ids = binding ? Object.keys(binding.cards) : [];
  const total = ids.length;
  const opened = new Set(binding?.opened ?? []);
  const rest = ids.filter((id) => !opened.has(id) && !readIds.has(id)).length;
  const today = week.bars.find((b) => b.isToday)?.ms ?? 0;
  const minutes = !issue && today > 0 ? Math.max(1, Math.round(today / 60_000)) : 0;

  const feeds = new Set(binding ? Object.values(binding.cards).map((c) => c.feedId) : []).size;
  const line = colophonLine({ stories: total, feeds, read: opened.size, minutes, next: issue ? null : nextBindTime() });

  return (
    <div className="ed-end" data-testid="edition-end">
      <div className="ed-end-grid">
        <div className="ed-end-coast" data-testid="edition-coast">
          <CoastPicture kind={binding?.kind} held={held} />
        </div>
        <div className="ed-end-text">
          {binding ? <h2 data-testid="edition-colophon">{colophonTitle(binding.date, binding.kind)}</h2> : null}
          <p data-testid="edition-tally">{line}</p>
          {rest > 0 ? (
            <div className="ed-end-actions">
              <button type="button" className="ed-btn" data-primary="true" data-testid="edition-mark-rest" onClick={() => void markRest()}>
                Mark the other {rest.toLocaleString('en-GB')} read
              </button>
              <button type="button" className="ed-btn" data-testid="edition-leave" onClick={home}>
                Leave them
              </button>
            </div>
          ) : (
            <div className="ed-end-actions">
              <button type="button" className="ed-btn" data-testid="edition-leave" onClick={home}>
                Back to the cover
              </button>
            </div>
          )}
          {!issue ? (
            <div className="ed-end-actions">
              <button type="button" className="ed-btn ed-btn-quiet" data-testid="edition-new-end" disabled={effectiveOffline} onClick={() => void bindManual()}>
                Make a new edition
              </button>
            </div>
          ) : null}
          <div className="ed-end-note">
            {issue ? 'A past issue: stories you open here are kept in it' : null}
            {held.length > 0 ? (
              <span data-testid="edition-held-note">{held.length === 1 ? '1 story waits' : `${held.length} stories wait`} for tomorrow. </span>
            ) : null}
            {!issue && newCount > 0 ? (
              <>
                {newCount.toLocaleString('en-GB')} new since this morning {newCount === 1 ? 'is' : 'are'} in{' '}
                <button type="button" onClick={onOpenAll}>
                  All feeds
                </button>
              </>
            ) : null}
          </div>
          <section className="ed-end-week" aria-label="This week" data-testid="reading-week-card">
            <div className="ed-end-week-head">
              <span className="ed-end-week-kick">This week</span>
              <span className="ed-end-week-total" data-testid="reading-week-total">
                {formatActive(week.totalMs)}
              </span>
            </div>
            <div className="ed-end-stacks" role="img" aria-label={`Reading time per day, last seven days: ${formatActive(week.totalMs)} in all`}>
              <WeekPicture days={stacks} />
            </div>
            <div className="ed-end-week-foot">
              <span>{formatCounts(week)}</span>
              <span>Time read on this device</span>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
