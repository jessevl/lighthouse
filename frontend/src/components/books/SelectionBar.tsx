/**
 * @file SelectionBar.tsx
 * @description The bar that floats at the foot of the library while books are being selected: how many are marked, "Add to collection" (the collections with a tick where every marked book already is, and New collection), "Remove from collection" while a collection is open, and Done. It does the adding; BooksView owns which books are marked.
 * Used by: BooksView.
 */
import { useState } from 'react';
import { askName } from './bookAsk';
import { LineIcon } from '@/icons/LineIcon';
import { Menu, type MenuNode } from '@/components/ui/Menu';
import { useBooksStore } from '@/stores/books';

interface SelectionBarProps {
  ids: string[];
  onDone: () => void;
}

export function SelectionBar({ ids, onDone }: SelectionBarProps) {
  const collections = useBooksStore((s) => s.collections);
  const open = useBooksStore((s) => s.libraryCollection);
  const addToCollection = useBooksStore((s) => s.addToCollection);
  const removeFromCollection = useBooksStore((s) => s.removeFromCollection);
  const createCollection = useBooksStore((s) => s.createCollection);
  const [buttonEl, setButtonEl] = useState<HTMLButtonElement | null>(null);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const [note, setNote] = useState('');

  const say = (text: string) => {
    setNote(text);
    window.setTimeout(() => setNote(''), 2500);
  };
  const add = (id: string, name: string) =>
    void addToCollection(id, ids)
      .then(() => say(`Added to ${name}`))
      .catch(() => say('Could not add them'));

  const nodes: MenuNode[] = [
    ...collections.map((c): MenuNode => ({ type: 'item', id: `sel-${c.id}`, label: c.name, checked: ids.length > 0 && ids.every((b) => c.book_ids.includes(b)), onSelect: () => add(c.id, c.name) })),
    ...(collections.length ? [{ type: 'sep' } satisfies MenuNode] : []),
    {
      type: 'item', id: 'sel-new', label: 'New collection…', icon: <LineIcon name="plus" size={16} />,
      onSelect: () => {
        void askName('Name of the new collection').then((name) => {
          if (name) return createCollection(name).then((c) => add(c.id, c.name)).catch(() => say('Could not create it'));
        });
      },
    },
  ];

  return (
    <div className="bk-selbar" role="toolbar" aria-label="Selected books" data-testid="selection-bar">
      <span aria-live="polite">{note || (ids.length === 0 ? 'Select books' : `${ids.length} selected`)}</span>
      <button
        ref={setButtonEl}
        type="button"
        className="lh-tool bk-pill"
        disabled={ids.length === 0}
        aria-haspopup="menu"
        aria-expanded={at !== null}
        data-testid="add-to-collection"
        onClick={() => {
          if (at) return setAt(null);
          const r = buttonEl?.getBoundingClientRect();
          if (r) setAt({ x: r.left, y: r.bottom + 6 });
        }}
      >
        <LineIcon name="allboards" inherit size={15} aria-hidden="true" />
        Add to collection
      </button>
      {open ? (
        <button
          type="button"
          className="lh-tool bk-pill"
          disabled={ids.length === 0}
          onClick={() => void Promise.all(ids.map((b) => removeFromCollection(open, b))).then(() => say('Removed')).catch(() => say('Could not remove them'))}
        >
          Remove from collection
        </button>
      ) : null}
      <button type="button" className="lh-tool bk-pill" onClick={onDone}>
        Done
      </button>
      {at ? <Menu nodes={nodes} ariaLabel="Add to collection" x={at.x} y={at.y} restoreFocus={buttonEl} toggleAnchor={buttonEl} onClose={() => setAt(null)} /> : null}
    </div>
  );
}
