/**
 * @file ReadingPills.tsx
 * @description The counts of Reading now as four pills under Continue reading: "1 of 12 · this year" (press edits the yearly goal in a small popover under it), "8 in the library" (opens Library), "3 highlights" (opens Highlights) and "This week · 0 m" (opens the reading week card under the pills). The goal has no ring of its own: the case in the picture shows it.
 *
 * Used by: BooksView.
 */
import { useState } from 'react';
import { ReadingWeekCard } from '@/components/ui/ReadingWeekCard';
import { formatActive, useReadingWeek } from '@/lib/reading-week';
import { GoalEditor } from './GoalEditor';
import './books.css';

interface ReadingPillsProps {
  yearlyGoal: number;
  finishedThisYear: number;
  totalBooks: number;
  highlightsCount: number;
  onSetGoal: (n: number) => void;
  onOpenLibrary: () => void;
  onOpenHighlights: () => void;
}

const count = (n: number) => n.toLocaleString('en-GB');

export function ReadingPills({ yearlyGoal, finishedThisYear, totalBooks, highlightsCount, onSetGoal, onOpenLibrary, onOpenHighlights }: ReadingPillsProps) {
  const [editing, setEditing] = useState(false);
  const [weekOpen, setWeekOpen] = useState(false);
  const week = useReadingWeek();
  const hasGoal = yearlyGoal > 0;
  return (
    <div className="bk-pills" data-testid="books-stats">
      <div className="bk-pillrow">
        <div className="relative">
          <button type="button" className="bk-pill" data-testid="goal-tile" aria-haspopup="dialog" aria-expanded={editing} onClick={() => setEditing((o) => !o)}>
            {hasGoal ? (
              <>
                <b>
                  {finishedThisYear} of {yearlyGoal}
                </b>{' '}
                <span>this year</span>
              </>
            ) : (
              <b>Set a yearly goal</b>
            )}
          </button>
          {editing ? <GoalEditor goal={yearlyGoal} onSetGoal={onSetGoal} onClose={() => setEditing(false)} /> : null}
        </div>
        <button type="button" className="bk-pill" onClick={onOpenLibrary}>
          <b>{count(totalBooks)}</b>{' '}
          <span>in the library</span>
        </button>
        <button type="button" className="bk-pill" onClick={onOpenHighlights}>
          <b>{count(highlightsCount)}</b>{' '}
          <span>{highlightsCount === 1 ? 'highlight' : 'highlights'}</span>
        </button>
        <button type="button" className="bk-pill" aria-expanded={weekOpen} onClick={() => setWeekOpen((o) => !o)}>
          <span>This week</span>{' '}
          <b>{formatActive(week.totalMs)}</b>
        </button>
      </div>
      {weekOpen ? <ReadingWeekCard className="bk-weekcard" /> : null}
    </div>
  );
}
