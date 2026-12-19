/**
 * @file EditionBar.tsx
 * @description Today's bar, in the shared bar's skin: the edition glyph, "Today" and the meta "Saturday 14 March · bound at 06:00"; on the right the section pill (dot, name, "n/N" inside a section, chevron; it opens the section menu), "N new" when new stories wait, and the page pill ‹ 3 / 12 ›. No chip strip: the sections live in the pill's menu and in the foot line's map. After the date come the "This week" and "What's new" pills. A narrow stage drops This week first, then What's new, then the meta, then the pill's arrows (container queries in edition.css and todayPills.css).
 * While the edition is bound the bar reads "Binding today's edition…"; an empty or offline edition keeps just the title and the new-stories pill.
 * On the phone the header says "Today" and holds the section pill (EditionSectionPill, set by EditionView), so the bar is one slim row: the date line with what is left ("Thursday 10 December · 60 left", it opens the Issues sheet), This week, and "3 / 18" on the right, with no arrow buttons.
 * The date in the meta is the button of the Issues menu; while a past issue is shown the meta reads "Friday 13 March · past issue" and a "Back to today" pill is first on the right.
 * Today draws this in place of DockedBar (there is no View menu here).
 * Used by: EditionView.
 */
import { LineIcon } from '@/icons/LineIcon';
import { dateLabel, editionName, timeLabel } from '@/lib/edition/schedule';
import { useEditionStore } from '@/stores/edition';
import { BackToToday, IssuesButton, IssuesPhoneButton } from './IssuesMenu';
import { NewPill } from './NewPill';
import { TodayPills } from './TodayPills';
import { EditionSectionPill } from './EditionSectionPill';
import { BarSync } from '@/components/shell/SyncStatus';

const Chevron = ({ dir }: { dir: 'prev' | 'next' }) => (
  <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d={dir === 'prev' ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'} />
  </svg>
);

interface EditionBarProps {
  phone: boolean;
  /** `ready`: the full bar; `binding`: the edition is being bound; `plain`: an empty or offline edition. */
  state: 'ready' | 'binding' | 'plain';
}

export function EditionBar({ phone, state }: EditionBarProps) {
  const binding = useEditionStore((s) => s.binding);
  const issue = useEditionStore((s) => s.issue);
  const pageCount = useEditionStore((s) => s.pages.length);
  const page = useEditionStore((s) => s.page);
  const turnBy = useEditionStore((s) => s.turnBy);
  const left = useEditionStore((s) => s.sections.reduce((sum, section) => sum + (section.left ?? 0), 0));
  const meta = state === 'binding' ? "Binding today's edition…" : null;
  const suffix = issue ? '· past issue' : binding ? `· bound at ${timeLabel(binding.boundAt)}` : '';

  return (
    <div className={phone ? 'ed-bar' : 'ed-bar lh-dock'} data-testid="edition-bar" role="toolbar" aria-label="Today">
      {phone ? (
        state === 'binding' ? (
          <span className="ed-meta">{meta}</span>
        ) : state === 'ready' && binding ? (
          <>
            <IssuesPhoneButton date={dateLabel(binding.date)} tail={issue ? 'past issue' : `${left} left`} />
            <TodayPills />
          </>
        ) : null
      ) : (
        <>
          <LineIcon name="edition" size={20} />
          <span className="lh-dock-title">{editionName(binding?.kind)}</span>
          <BarSync />
          {meta ? <span className="lh-dock-count ed-meta">{meta}</span> : binding ? <IssuesButton date={dateLabel(binding.date)} suffix={suffix} /> : null}
          {state === 'ready' && binding ? <TodayPills /> : null}
        </>
      )}
      <span className="ed-spacer" />

      {state === 'ready' ? (
        <>
          <BackToToday />
          {!phone ? <EditionSectionPill phone={false} /> : null}
          <NewPill />
          <span className="ed-pg">
            {!phone ? (
              <button type="button" className="ed-pg-btn" aria-label="Previous page" disabled={page <= 0} onClick={() => turnBy(-1)}>
                <Chevron dir="prev" />
              </button>
            ) : null}
            <span className="ed-pagenum" data-testid="edition-pagenum" aria-live="polite">
              {pageCount > 0 ? `${page + 1} / ${pageCount}` : ''}
            </span>
            {!phone ? (
              <button type="button" className="ed-pg-btn" aria-label="Next page" disabled={page >= pageCount - 1} onClick={() => turnBy(1)}>
                <Chevron dir="next" />
              </button>
            ) : null}
          </span>
        </>
      ) : (
        <NewPill />
      )}
    </div>
  );
}
