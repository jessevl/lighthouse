/**
 * @file ReadingWeekCard.tsx
 * @description A quiet reading week: the time read in the last seven days, seven bars with today in coral, and what was read. Measured on this device by lib/reading-activity, so it says so. No streak, goal or badge. A day with nothing has an empty bar.
 * Used by: StoryList (the foot of Today), ReadingPills (Books).
 */
import { formatActive, formatCounts, useReadingWeek } from '@/lib/reading-week';
import { cn } from '@frameer/lib/design-system';
import './reading-week.css';

export function ReadingWeekCard({ className }: { className?: string }) {
  const week = useReadingWeek();
  return (
    <section className={cn('rw-card', className)} aria-label="This week" data-testid="reading-week-card">
      <div className="rw-head">
        <span className="rw-kick">This week</span>
        <span className="rw-total" data-testid="reading-week-total">
          {formatActive(week.totalMs)}
        </span>
      </div>
      <div className="rw-bars" role="img" aria-label={`Reading time per day, last seven days: ${formatActive(week.totalMs)} in all`}>
        {week.bars.map((bar) => (
          <span
            key={bar.key}
            className="rw-bar"
            data-today={bar.isToday}
            data-empty={bar.ms === 0}
            title={`${bar.key}: ${formatActive(bar.ms)}`}
            style={bar.ms > 0 ? { height: `${Math.max(bar.fraction * 100, 8)}%` } : undefined}
          />
        ))}
      </div>
      <div className="rw-foot">
        <span>{formatCounts(week)}</span>
        <span className="rw-device">on this device</span>
      </div>
    </section>
  );
}
