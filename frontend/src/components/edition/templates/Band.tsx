/**
 * @file Band.tsx
 * @description The slim band that names a small section over the first row of its first page: a dot in the section's hue, the name and its count, on paper-3 (the hue is the dot only).
 * Used by: components/edition/PageView.
 */
import type { SectionSummary } from '@/lib/edition/types';

export function Band({ summary, columns }: { summary: SectionSummary | undefined; columns: number }) {
  return (
    <div className="ed-band" data-band style={{ gridColumn: `1 / span ${columns}`, gridRow: 1 }}>
      <span className="ed-dot" aria-hidden="true" />
      <b>{summary?.title ?? ''}</b>
      {summary && (
        <span>
          {summary.count} {summary.count === 1 ? 'story' : 'stories'}
        </span>
      )}
    </div>
  );
}
