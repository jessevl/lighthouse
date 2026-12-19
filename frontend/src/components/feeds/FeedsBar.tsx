/**
 * @file FeedsBar.tsx
 * @description The Feeds view's parts of the docked bar: "N followed", the Feeds / Folders tabs and the All | Problems N | Paused segment, then the one "Import or export" tool and the coral "Follow" button.
 * Used by: DockedBar (count and segments), routes/_app.tsx (tools, through the bar's actions slot).
 */
import { useEffect, useRef } from 'react';
import ContextMenu, { type ContextMenuItem } from '@frameer/components/ui/ContextMenu';
import { LineIcon } from '@/icons/LineIcon';
import { countProblems } from '@/lib/feed-health';
import { exportOpml, importOpmlFile } from '@/lib/opml';
import { useFeedsViewStore, type FeedsFilter } from '@/stores/feedsView';
import { useToastsStore } from '@/stores/toasts';
import { useManagedFeeds } from './FeedsView';
import './feeds.css';

function say(message: string) {
  useToastsStore.getState().push({ message, durationMs: 3000 });
}

export function FeedsBarCount() {
  const managed = useManagedFeeds();
  return <>{managed.length.toLocaleString('en-GB')} followed</>;
}

/** The filter field. "/" focuses it: a capture listener that stops the global "/" from opening search. */
function FeedsFilterField() {
  const query = useFeedsViewStore((s) => s.query);
  const setQuery = useFeedsViewStore((s) => s.setQuery);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      event.preventDefault();
      event.stopPropagation();
      input.current?.focus();
      input.current?.select();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
  return (
    <label className="lh-fv-filter">
      <LineIcon name="search" size={16} />
      <input
        ref={input}
        type="text"
        aria-label="Filter feeds"
        placeholder="Filter feeds"
        data-testid="feeds-filter"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return;
          event.stopPropagation();
          if (query) setQuery('');
          else event.currentTarget.blur();
        }}
      />
    </label>
  );
}

export function FeedsBarSegment() {
  const managed = useManagedFeeds();
  const tab = useFeedsViewStore((s) => s.tab);
  const filter = useFeedsViewStore((s) => s.filter);
  const setTab = useFeedsViewStore((s) => s.setTab);
  const setFilter = useFeedsViewStore((s) => s.setFilter);
  const problems = countProblems(managed);
  const filters: { id: FeedsFilter; label: string }[] = [
    { id: 'all', label: 'All' },
    { id: 'problems', label: 'Problems' },
    { id: 'paused', label: 'Paused' },
  ];

  return (
    <>
      <div className="lh-seg" role="group" aria-label="View">
        <button type="button" className="lh-sb" aria-pressed={tab === 'feeds'} onClick={() => setTab('feeds')}>
          Feeds
        </button>
        <button type="button" className="lh-sb" aria-pressed={tab === 'folders'} onClick={() => setTab('folders')}>
          Folders
        </button>
      </div>
      {tab === 'feeds' ? (
        <div className="lh-seg" role="group" aria-label="Show">
          {filters.map(({ id, label }) => (
            <button key={id} type="button" className="lh-sb" aria-pressed={filter === id} onClick={() => setFilter(id)}>
              {label}
              {id === 'problems' && problems > 0 ? <b className="lh-fv-pbadge" data-testid="problems-count">{problems}</b> : null}
            </button>
          ))}
        </div>
      ) : null}
      {tab === 'feeds' ? <FeedsFilterField /> : null}
    </>
  );
}

export function FeedsBarActions({ onFollow }: { onFollow: () => void }) {
  const fileInput = useRef<HTMLInputElement>(null);

  const items: ContextMenuItem[] = [
    { id: 'import', label: 'Import OPML…', icon: <LineIcon name="importopml" size={16} />, onClick: () => fileInput.current?.click() },
    {
      id: 'export',
      label: 'Export OPML',
      icon: <LineIcon name="download" size={16} />,
      onClick: () => void exportOpml().catch(() => say('Could not export your feeds')),
    },
  ];

  return (
    <>
      <input
        ref={fileInput}
        type="file"
        accept=".opml,.xml,text/xml"
        hidden
        aria-label="OPML file"
        data-testid="bar-opml-file"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (!file) return;
          importOpmlFile(file).then(
            (result) => say(result.message || 'Imported'),
            (err: unknown) => say(err instanceof Error ? err.message : 'Could not import this file'),
          );
        }}
      />
      <ContextMenu items={items} trigger="click">
        <button type="button" className="lh-tool" aria-haspopup="menu" data-testid="bar-import-export">
          Import or export
        </button>
      </ContextMenu>
      <button type="button" className="lh-cta" onClick={onFollow} data-testid="bar-follow">
        <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 7.5v9M7.5 12h9" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
        Follow
      </button>
    </>
  );
}
