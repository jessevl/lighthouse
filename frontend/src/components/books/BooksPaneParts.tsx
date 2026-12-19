/**
 * @file BooksPaneParts.tsx
 * @description What the Books pane holds: the rows Reading now, Library, Highlights and On this device; the four status rows Unfinished, Not started, Reading and Finished (`STATUS_ROWS`) under a Library kicker; the series (with counts) under a Series kicker; the reader's collections under a Collections kicker (a row per collection, "New collection" asks for a name in the row, right-click or the menu key renames or deletes one); and the authors with several books under an Authors kicker. Picking a row sets what the stage shows (stores/books.ts).
 * Used by: shell/panes.tsx (BooksPane).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { PaneRow, PaneSection } from '@/components/shell/PaneParts';
import { useOfflineRegistry } from '@/stores/offline';
import { useBooksStore } from '@/stores/books';
import { useCommonplaceStore } from '@/stores/commonplace';
import { useHighlightCount } from '@/hooks/useHighlightCount';
import { getBookPercentage } from './libraryFilters';
import { Menu } from '@/components/ui/Menu';
import { LineIcon } from '@/icons/LineIcon';
import { STATUS_ROWS, VIEW_ROWS, seriesCounts, statusCounts, topAuthors } from './libraryModel';
import './books.css';

/** The collections section: its rows, the name field for a new or renamed one, and the menu that renames or deletes. */
function CollectionRows({ library }: { library: boolean }) {
  const collections = useBooksStore((s) => s.collections);
  const current = useBooksStore((s) => s.libraryCollection);
  const setCollection = useBooksStore((s) => s.setLibraryCollection);
  const createCollection = useBooksStore((s) => s.createCollection);
  const renameCollection = useBooksStore((s) => s.renameCollection);
  const deleteCollection = useBooksStore((s) => s.deleteCollection);
  // 'new' asks for a name for a new collection; an id renames that one.
  const [naming, setNaming] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const busy = useRef(false);

  const begin = (target: string, initial: string) => {
    setNaming(target);
    setName(initial);
    setError('');
    window.setTimeout(() => inputRef.current?.focus(), 0);
  };
  const submit = async () => {
    if (busy.current) return;
    busy.current = true;
    const value = name.trim();
    if (!value) {
      setNaming(null);
      busy.current = false;
      return;
    }
    try {
      if (naming === 'new') {
        const created = await createCollection(value);
        setCollection(created.id);
      } else if (naming) await renameCollection(naming, value);
      setNaming(null);
    } catch (err) {
      setError(String((err as Error).message).includes('409') ? 'That name is taken' : 'Could not save that name');
    } finally {
      busy.current = false;
    }
  };
  const menuTarget = menu ? collections.find((c) => c.id === menu.id) : undefined;

  return (
    <PaneSection title="Collections">
      {collections.map((c) =>
        naming === c.id ? null : (
          <PaneRow
            key={c.id}
            label={c.name}
            count={c.book_ids.length}
            current={library && current === c.id}
            onClick={() => setCollection(c.id)}
            onContextMenu={(event) => {
              event.preventDefault();
              setMenu({ id: c.id, x: event.clientX, y: event.clientY });
            }}
            onKeyDown={(event) => {
              if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
                event.preventDefault();
                const r = event.currentTarget.getBoundingClientRect();
                setMenu({ id: c.id, x: r.left + 16, y: r.bottom });
              }
            }}
          />
        ),
      )}
      {naming ? (
        <div className="bk-newcol">
          <input
            ref={inputRef}
            type="text"
            value={name}
            maxLength={80}
            aria-label={naming === 'new' ? 'Name of the new collection' : 'New name of the collection'}
            placeholder="Collection name"
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void submit();
              else if (event.key === 'Escape') setNaming(null);
            }}
            onBlur={() => void submit()}
          />
          {error ? <span className="bk-newcol-err" role="alert">{error}</span> : null}
        </div>
      ) : (
        <PaneRow label="New collection" icon={<LineIcon name="plus" size={16} />} className="bk-newcol-row" onClick={() => begin('new', '')} keepOpen />
      )}
      {menu && menuTarget ? (
        <Menu
          ariaLabel={`${menuTarget.name} options`}
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          nodes={[
            { type: 'item', id: 'rename', label: 'Rename', icon: <LineIcon name="rename" size={16} />, onSelect: () => begin(menuTarget.id, menuTarget.name) },
            { type: 'item', id: 'delete', label: 'Delete collection', icon: <LineIcon name="trash" size={16} />, danger: true, onSelect: () => void deleteCollection(menuTarget.id).catch(() => {}) },
          ]}
        />
      ) : null}
    </PaneSection>
  );
}

export function BooksPaneRows() {
  const books = useBooksStore((s) => s.books);
  const progressCache = useBooksStore((s) => s.progressCache);
  const view = useBooksStore((s) => s.view);
  const status = useBooksStore((s) => s.libraryStatus);
  const author = useBooksStore((s) => s.libraryAuthor);
  const series = useBooksStore((s) => s.librarySeries);
  const collection = useBooksStore((s) => s.libraryCollection);
  const setSeries = useBooksStore((s) => s.setLibrarySeries);
  const fetchCollections = useBooksStore((s) => s.fetchCollections);
  const setView = useBooksStore((s) => s.setBooksView);
  const setStatus = useBooksStore((s) => s.setLibraryStatus);
  const setAuthor = useBooksStore((s) => s.setLibraryAuthor);
  const registry = useOfflineRegistry();

  const reading = useMemo(() => books.filter((b) => {
    const pct = getBookPercentage(progressCache, b.id);
    return pct > 0 && pct < 1;
  }).length, [books, progressCache]);
  const counts = useMemo(() => statusCounts(books, progressCache), [books, progressCache]);
  const authors = useMemo(() => topAuthors(books), [books]);
  const seriesRows = useMemo(() => seriesCounts(books), [books]);
  useEffect(() => {
    void fetchCollections();
  }, [fetchCollections]);
  const highlights = useHighlightCount();
  const onDevice = useMemo(() => registry.filter((i) => i.type === 'book').length, [registry]);

  const library = view === 'library';
  return (
    <>
      <PaneRow label={VIEW_ROWS.reading.label} icon={VIEW_ROWS.reading.icon} count={reading} current={view === 'reading'} onClick={() => setView('reading')} />
      <PaneRow label={VIEW_ROWS.library.label} icon={VIEW_ROWS.library.icon} count={books.length} current={library && !status && !author && !series && !collection} onClick={() => setView('library')} />
      <PaneRow label={VIEW_ROWS.highlights.label} icon={VIEW_ROWS.highlights.icon} count={highlights} current={view === 'highlights'} onClick={() => { useCommonplaceStore.getState().setKind('all'); setView('highlights'); }} />
      <PaneRow label={VIEW_ROWS.device.label} icon={VIEW_ROWS.device.icon} count={onDevice} current={view === 'device'} onClick={() => setView('device')} />

      <PaneSection title="Library">
        {STATUS_ROWS.map((row) => (
          <PaneRow
            key={row.id}
            label={row.label}
            icon={<span className="bk-dot" data-status={row.id}><i /></span>}
            count={counts[row.id]}
            current={library && status === row.id}
            onClick={() => setStatus(row.id)}
          />
        ))}
      </PaneSection>

      {seriesRows.length > 0 ? (
        <PaneSection title="Series">
          {seriesRows.map((row) => (
            <PaneRow key={row.series} label={row.series} count={row.count} current={library && series === row.series} onClick={() => setSeries(row.series)} />
          ))}
        </PaneSection>
      ) : null}

      <CollectionRows library={library} />

      {authors.length > 0 ? (
        <PaneSection title="Authors">
          {authors.map((a) => (
            <PaneRow key={a.author} label={a.author} count={a.count} current={library && author === a.author} onClick={() => setAuthor(a.author)} />
          ))}
        </PaneSection>
      ) : null}
    </>
  );
}
