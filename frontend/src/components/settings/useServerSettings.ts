/**
 * @file useServerSettings.ts
 * @description Server-backed settings with no Save button: loads GET /settings once, answers reads by dotted key
 * ("retention.max_age_days"), and writes each change through the autosaver (debounced for text and numbers,
 * immediate for switches and segments). Exposes the quiet save status for the section title.
 * Used by: the Reading, Feeds, Books, Storage, Server and Compass pages.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, type ServerSettingsBlob } from '@/api/client';
import { createAutoSaver, type AutoSaver, type SaveStatus } from '@/lib/autosave';

function readPath(blob: ServerSettingsBlob | null, key: string): unknown {
  return key
    .split('.')
    .reduce<unknown>((node, part) => (node != null && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined), blob);
}

export interface ServerSettings {
  loaded: boolean;
  loadError: string | null;
  status: SaveStatus;
  saveError: string | null;
  /** The current value: a local edit if there is one, else the server's, else the fallback. */
  get<T>(key: string, fallback: T): T;
  /** Change a value. `immediate` skips the quiet period (switches, segments). */
  set(key: string, value: unknown, immediate?: boolean): void;
  retry(): void;
}

export function useServerSettings(onSaved?: () => void): ServerSettings {
  const [blob, setBlob] = useState<ServerSettingsBlob | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [edits, setEdits] = useState<Record<string, unknown>>({});
  const [status, setStatus] = useState<SaveStatus>('idle');
  const [saveError, setSaveError] = useState<string | null>(null);
  const onSavedRef = useRef(onSaved);
  useEffect(() => {
    onSavedRef.current = onSaved;
  }, [onSaved]);

  useEffect(() => {
    let cancelled = false;
    api
      .getSettings()
      .then((s) => !cancelled && setBlob(s ?? {}))
      .catch((err) => {
        if (cancelled) return;
        console.error('[settings] Failed to load server settings:', err);
        setLoadError('Couldn’t load the server settings');
        setBlob({});
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // eslint-disable-next-line react-hooks/refs -- the ref is read only when a save finishes, never while rendering; the saver is created once
  const [saver] = useState<AutoSaver>(() =>
    createAutoSaver({
      save: async (patch) => {
        await api.updateSettings(patch);
        onSavedRef.current?.();
      },
      onStatus: (s, error) => {
        setStatus(s);
        setSaveError(s === 'error' ? error ?? 'Failed to save' : null);
      },
    }),
  );
  // Closing the section sends whatever is still waiting for its quiet period.
  useEffect(() => {
    return () => {
      void saver.flush();
    };
  }, [saver]);

  const get = useCallback(
    <T,>(key: string, fallback: T): T => {
      if (key in edits) return edits[key] as T;
      const value = readPath(blob, key);
      return value === undefined || value === null ? fallback : (value as T);
    },
    [blob, edits],
  );

  const set = useCallback((key: string, value: unknown, immediate = false) => {
    setEdits((prev) => ({ ...prev, [key]: value }));
    saver.queue({ [key]: value }, immediate);
  }, [saver]);

  const retry = useCallback(() => void saver.retry(), [saver]);

  return useMemo(
    () => ({ loaded: blob !== null, loadError, status, saveError, get, set, retry }),
    [blob, loadError, status, saveError, get, set, retry],
  );
}

/** Server booleans arrive as true/false or "true"/"false". */
export function asBool(value: unknown, fallback: boolean): boolean {
  if (value === true || value === 'true') return true;
  if (value === false || value === 'false') return false;
  return fallback;
}
