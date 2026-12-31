/**
 * @file EditionFoot.tsx
 * @description The phone's one row under Today's page: Contents on the left (the sheet with the sections, ContentsSheet), "2 of 6" and the way to the next page on the right. Between them, only when it applies, the one thing that changes the edition itself: the way back from a past edition, or a new edition that came while this one is on screen. It keeps its height while the edition is bound and in an edition with nothing in it, so the page above never changes size; it then says what is happening, or offers the new stories.
 * Used by: EditionView.
 */
import { LineIcon } from '@/icons/LineIcon';
import { useEditionStore } from '@/stores/edition';
import { useEditionMenuStore } from '@/stores/editionMenu';
import type { EditionBarState } from './EditionBar';
import { BackToToday } from './IssuesMenu';
import { NewPill } from './NewPill';

export function EditionFoot({ state }: { state: EditionBarState }) {
  const page = useEditionStore((s) => s.page);
  const count = useEditionStore((s) => s.pages.length);
  const issue = useEditionStore((s) => s.issue);
  const due = useEditionStore((s) => s.dueWhileShown);
  const bindNow = useEditionStore((s) => s.bindNow);
  const turnBy = useEditionStore((s) => s.turnBy);
  const open = useEditionMenuStore((s) => s.open);
  const setOpen = useEditionMenuStore((s) => s.setOpen);
  const last = page >= count - 1;
  return (
    <div className="ed-foot-row" data-testid="edition-foot">
      {state === 'ready' ? (
        <>
          <button type="button" data-testid="edition-section-menu" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
            <LineIcon name="list" size={18} />
            Contents
          </button>
          {issue !== null ? (
            <BackToToday />
          ) : due ? (
            <button type="button" className="ed-pill" data-testid="edition-pill" data-kind="due" aria-label="New edition: a new Today is ready, open it" onClick={() => void bindNow()}>
              New edition
            </button>
          ) : null}
          <button type="button" aria-label={last ? `Page ${page + 1} of ${count}` : `Page ${page + 1} of ${count}. Next page`} disabled={last} onClick={() => turnBy(1)}>
            <span className="ed-pagenum" data-testid="edition-pagenum" aria-live="polite">
              {page + 1} of {count}
            </span>
            {last ? null : <LineIcon name="chevright" size={16} />}
          </button>
        </>
      ) : state === 'binding' ? (
        <span>Binding today&apos;s edition…</span>
      ) : (
        <NewPill />
      )}
    </div>
  );
}
