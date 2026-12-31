/**
 * @file ContentsSheet.tsx
 * @description The phone's Contents: what is in this edition, one tap from any page. The editor's note when there is one (EditionAi), then the front page and each section with how many stories are left in it, then the past editions, which open their own sheet in this one's place. On a past edition the first row goes back to today.
 * Used by: EditionView (the phone).
 */
import { useState } from 'react';
import { PhoneSheet } from '@/components/shell/mobile/PhoneSheet';
import { useEditorNote } from '@/hooks/useEditorNote';
import { LineIcon } from '@/icons/LineIcon';
import { useEditionStore } from '@/stores/edition';
import { useEditionMenuStore } from '@/stores/editionMenu';
import { EditorNote } from './EditionAi';
import { IssuesSheet } from './IssuesMenu';
import { useEditionWhere } from './SectionMenu';

export function ContentsSheet({ onOpen }: { onOpen(storyId: string): void }) {
  const open = useEditionMenuStore((s) => s.open);
  const setOpen = useEditionMenuStore((s) => s.setOpen);
  const [issues, setIssues] = useState(false);
  const { currentId } = useEditionWhere();
  const sections = useEditionStore((s) => s.sections);
  const cards = useEditionStore((s) => s.binding?.cards);
  const issue = useEditionStore((s) => s.issue);
  const note = useEditorNote();

  const close = () => setOpen(false);
  /** The sheet leaves first, so what it opens is not covered by it. */
  const go = (action: () => void) => () => {
    close();
    action();
  };
  const { home, jumpSection, backToToday } = useEditionStore.getState();

  return (
    <>
      <PhoneSheet open={open} onClose={close} label="In this edition">
        <h2 className="ed-ct-title">In this edition</h2>
        {note && cards ? <EditorNote lines={note.lines} model={note.model} cards={cards} onOpen={(id) => go(() => onOpen(id))()} /> : null}
        <div className="ed-ct" data-testid="edition-section-sheet">
          {issue !== null ? (
            <button type="button" className="ed-ct-back" onClick={go(() => void backToToday())}>
              <span className="lb">Back to today</span>
            </button>
          ) : null}
          <button type="button" aria-current={currentId === 'cover' ? 'true' : undefined} onClick={go(home)}>
            <span className="lb">Front page</span>
          </button>
          {sections
            .filter((s) => s.pages > 0)
            .map((s) => (
              <button key={s.id} type="button" data-section={s.id} aria-current={currentId === s.id ? 'true' : undefined} onClick={go(() => jumpSection(s.id))}>
                <span className="lb">{s.title}</span>
                <span className="vl">{s.left > 0 ? `${s.left} left` : 'Read'}</span>
              </button>
            ))}
          <button type="button" data-testid="edition-issues" aria-haspopup="dialog" onClick={go(() => setIssues(true))}>
            <span className="lb">Past editions</span>
            <LineIcon name="chevright" size={16} />
          </button>
        </div>
      </PhoneSheet>
      <IssuesSheet open={issues} onClose={() => setIssues(false)} />
    </>
  );
}
