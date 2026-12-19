/**
 * @file EpubSearch.tsx
 * @description The reader's search: a card that floats over the page (a bottom sheet on a phone) with the field, the count and the list of
 * hits, each with its chapter and a snippet with the match marked; and the hook that lights the active hit on the page. Enter in the field goes
 * to the next hit, Shift+Enter to the previous; the card opens with `/` or Ctrl/⌘F and Escape closes it before it can close the reader.
 * The search itself (reading the book chapter by chapter) is useBookSearch.
 * Used by: EPUBReader.
 */
import { useEffect, useRef, type KeyboardEvent } from 'react';
import { LineIcon } from '@/icons/LineIcon';
import type { ReaderTone } from './EpubReaderChrome';
import type { SearchHit, SearchStatus } from './useBookSearch';

export interface EpubSearchProps {
  tone: ReaderTone;
  query: string;
  onQuery: (query: string) => void;
  hits: readonly SearchHit[];
  status: SearchStatus;
  truncated: boolean;
  /** Index of the hit on the page, or -1. */
  active: number;
  onPick: (index: number) => void;
  onStep: (direction: 1 | -1) => void;
  /** Enter was pressed before the first match arrived: the jump follows. */
  pending?: boolean;
  onClose: () => void;
}

export function EpubSearch({ tone, query, onQuery, hits, status, truncated, active, onPick, onStep, pending = false, onClose }: EpubSearchProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const activeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  // Escape closes the card before it can close the reader.
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      onClose();
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // Space and Enter belong to the field here, not to a page turn.
    if (event.key === ' ' || event.key === 'Enter') event.stopPropagation();
    if (event.key === 'Escape') {
      event.stopPropagation();
      onClose();
    }
    if (event.key === 'Enter' && event.target === inputRef.current) {
      event.preventDefault();
      onStep(event.shiftKey ? -1 : 1);
    }
  };

  const typed = query.trim().length > 0;
  const count = hits.length;
  const summary =
    pending && count === 0
      ? 'Finding the first match…'
      : status === 'searching' && count === 0
      ? 'Searching…'
      : count === 0
        ? typed && query.trim().length >= 2 && status === 'done'
          ? 'No matches'
          : ''
        : `${truncated ? `${count}+` : count} ${count === 1 ? 'match' : 'matches'}${status === 'searching' ? ', searching…' : ''}`;

  return (
    <>
      <div className="fixed inset-0 z-30 ep-scrim" onClick={onClose} />
      <div className="ep-toc ep-search" role="dialog" aria-label="Search in this book" data-testid="search-card" data-dark={tone.dark} onKeyDown={onKeyDown}>
        <div className="field">
          <LineIcon name="search" size={16} inherit aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            role="searchbox"
            aria-label="Search in this book"
            placeholder="Search in this book"
            autoComplete="off"
            spellCheck={false}
            value={query}
            onChange={(event) => onQuery(event.target.value)}
          />
          <button type="button" className="step" aria-label="Previous match" title="Previous match (Shift+Enter)" disabled={count === 0} onClick={() => onStep(-1)}>
            <LineIcon name="chevup" size={16} inherit />
          </button>
          <button type="button" className="step" aria-label="Next match" title="Next match (Enter)" disabled={count === 0} onClick={() => onStep(1)}>
            <LineIcon name="chevdown" size={16} inherit />
          </button>
          <button type="button" className="step" aria-label="Close search" title="Close search" onClick={onClose}>
            <LineIcon name="close" size={16} inherit />
          </button>
        </div>
        <div className="sum" role="status" aria-live="polite">
          {summary}
          {truncated ? ' · showing the first ones' : ''}
        </div>
        <ul className="hits" aria-label="Matches">
          {hits.map((hit, i) => (
            <li key={hit.id}>
              <button
                type="button"
                ref={i === active ? activeRef : undefined}
                className="hit"
                data-testid="search-hit"
                data-state={i === active ? 'on' : 'next'}
                aria-current={i === active ? 'location' : undefined}
                onClick={() => onPick(i)}
              >
                {hit.chapter ? <span className="ch">{hit.chapter}</span> : null}
                <span className="sn">
                  {hit.snippet.before}
                  <mark>{hit.snippet.match}</mark>
                  {hit.snippet.after}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
