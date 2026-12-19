/**
 * @file listenUi.ts
 * @description Small Listen-only view state that the media store has no place for: whether Manage shows is open (the pane's foot opens it, the stage draws it) and the entries a list view loaded from the server.
 * Used by: ListenPane, ListenView, ManageShows, NewView, History, ShowPage.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import { api } from '@/api/client';
import type { Entry, EntryQueryParams } from '@/types/api';

interface ListenUiState {
  manage: boolean;
  /** Phone only: the Shows tab (the pane's rows and shows) is showing. */
  shows: boolean;
  setManage: (open: boolean) => void;
  setShows: (open: boolean) => void;
}

export const useListenUi = create<ListenUiState>((set) => ({
  manage: false,
  shows: false,
  setManage: (open) => set({ manage: open }),
  setShows: (open) => set({ shows: open }),
}));

export interface EntryList {
  entries: Entry[];
  total: number;
  loading: boolean;
  failed: boolean;
  setEntries: (updater: (entries: Entry[]) => Entry[]) => void;
  reload: () => void;
}

/** The clock, refreshed each minute, for labels that read "x ago" or "ends around". */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

/** Entries of the shows, fetched when `key` changes. `feedId` asks for one show's entries. Local edits (`setEntries`) stay until the next load. */
export function useEntryList(params: EntryQueryParams, key: string, feedId?: string): EntryList {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [nonce, setNonce] = useState(0);
  const paramsRef = useRef(params);
  useLayoutEffect(() => {
    paramsRef.current = params;
  });

  useEffect(() => {
    let live = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a fetch effect: the loading flag must be raised when the request starts
    setLoading(true);
    setFailed(false);
    if (paramsRef.current.entry_ids && paramsRef.current.entry_ids.length === 0) {
      setEntries([]);
      setTotal(0);
      setLoading(false);
      return;
    }
    const request = feedId != null ? api.getFeedEntries(feedId, paramsRef.current) : api.getEntries(paramsRef.current);
    request
      .then((res) => {
        if (!live) return;
        setEntries(res.entries ?? []);
        setTotal(res.total ?? 0);
        setLoading(false);
      })
      .catch(() => {
        if (!live) return;
        setFailed(true);
        setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [key, feedId, nonce]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);
  return { entries, total, loading, failed, setEntries: (updater) => setEntries(updater), reload };
}

/** The ids of the shows that have episodes waiting in New (the dots in the pane), refreshed when the New count changes. */
export function useNewFeedIds(newCount: number | undefined): Set<string> {
  const [ids, setIds] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    let live = true;
    api
      .getEntries({ kind: 'show', media_state: 'new', limit: 200, order: 'published_at', direction: 'desc' })
      .then((res) => {
        if (live) setIds(new Set((res.entries ?? []).map((e) => e.feed_id)));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [newCount]);
  return ids;
}
