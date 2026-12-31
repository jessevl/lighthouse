/**
 * @file NewPill.tsx
 * @description The pill in the edition bar: "6 new" appends the stories that arrived since the bind as a last section (its title and label say "6 new since 06:00 · Add them"); when a new edition came due while Today is on screen it reads "A new Today is ready · Open it" instead and binds it. New stories never reshuffle the edition on their own.
 * Used by: EditionBar, EditionFoot.
 */
import { timeLabel } from '@/lib/edition/schedule';
import { useEditionStore } from '@/stores/edition';

export function NewPill() {
  const dueWhileShown = useEditionStore((s) => s.dueWhileShown);
  const newCount = useEditionStore((s) => s.newCount);
  const since = useEditionStore((s) => (s.binding ? (s.binding.addedAt ?? s.binding.boundAt) : null));
  const bindNow = useEditionStore((s) => s.bindNow);
  const addNew = useEditionStore((s) => s.addNew);

  if (dueWhileShown) {
    return (
      <button type="button" className="ed-pill" data-testid="edition-pill" data-kind="due" onClick={() => void bindNow()}>
        A new Today is ready · Open it
      </button>
    );
  }
  if (newCount > 0 && since !== null) {
    const full = `${newCount.toLocaleString('en-GB')} new since ${timeLabel(since)} · Add them`;
    return (
      <button type="button" className="ed-pill" data-testid="edition-pill" data-kind="new" title={full} aria-label={full} onClick={() => void addNew()}>
        {newCount.toLocaleString('en-GB')} new
      </button>
    );
  }
  return null;
}
