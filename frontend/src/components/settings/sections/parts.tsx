/**
 * @file parts.tsx
 * @description What several Settings pages share on top of Frameer's settings kit: the person's library and storage in numbers (`useServerStats`, `GET /v1/settings/stats`, read once per page), a row with one quiet button on its right (`ActionRow`), a one-line result under a group (`useResult`), Lighthouse's `{value, label}` option lists as the kit's segmented options, and the status of a failed request.
 * Used by: the Settings pages (sections/*).
 */
/* eslint-disable react-refresh/only-export-components -- the pages' small hooks and helpers live with the row they go with */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ROW_BUTTON, Row } from '@frameer/settings';
import type { LineName } from '@frameer/icons/LineIcon';
import { api } from '@/api/client';
// Lighthouse's own line drawings, which the kit's rows draw by name.
import '@/icons/lighthouseLine';
import type { ServerStats } from '@/types/api';

export { formatBytes } from '@frameer/components/ui';

/** The library and storage in numbers; `reload` reads them again (after a cleanup). Null while loading or when the read failed. */
export function useServerStats(): { stats: ServerStats | null; reload: () => void } {
  const [stats, setStats] = useState<ServerStats | null>(null);
  const reload = useCallback(() => {
    api.getStats().then(setStats, () => undefined);
  }, []);
  useEffect(reload, [reload]);
  return { stats, reload };
}

/** A row with one quiet pill button on its right (Export, Sync now, Fetch all feeds). */
export function ActionRow({ line, label, hint, value, action, onAction, busy, disabled, testId }: { line?: LineName; label: string; hint?: ReactNode; value?: ReactNode; action: string; onAction: () => void; busy?: boolean; disabled?: boolean; testId?: string }) {
  return (
    <Row
      line={line}
      label={label}
      hint={hint}
      value={value}
      control={
        <button type="button" className={ROW_BUTTON} disabled={busy || disabled} aria-busy={busy || undefined} onClick={onAction} data-testid={testId}>
          {action}
        </button>
      }
    />
  );
}

export interface Result {
  ok: boolean;
  text: string;
}

/** A result in words that goes away after a few seconds (a success) or stays until the next try (a failure). */
export function useResult(ms = 4000): [Result | null, (result: Result | null) => void] {
  const [result, setResult] = useState<Result | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  const show = useCallback(
    (next: Result | null) => {
      if (timer.current) clearTimeout(timer.current);
      setResult(next);
      if (next?.ok) timer.current = setTimeout(() => setResult(null), ms);
    },
    [ms],
  );
  return [result, show];
}

/** The result as a Note's role and words, for a group's foot. */
export function ResultNote({ result }: { result: Result | null }) {
  if (!result) return null;
  return (
    <span role={result.ok ? 'status' : 'alert'} className={result.ok ? undefined : 'text-[var(--hue-red-ink)]'}>
      {result.text}
    </span>
  );
}

/** Lighthouse's option lists (`{value, label}`, numbers or strings) as the kit's segmented options. */
export function segOptions<V extends string | number>(options: ReadonlyArray<{ value: V; label: string }>): Array<{ id: string; label: string }> {
  return options.map((o) => ({ id: String(o.value), label: o.label }));
}

/** The HTTP status of a failed `api` request ("API Error 404: …"), or 0. */
export function failedStatus(error: unknown): number {
  const match = error instanceof Error ? /API Error (\d{3})/.exec(error.message) : null;
  return match ? Number(match[1]) : 0;
}

/** "1 feed", "3 feeds". */
export function count(n: number, one: string, many: string = `${one}s`): string {
  return `${n.toLocaleString()} ${n === 1 ? one : many}`;
}

/** The last 14 days as sparkline points, oldest first ("Mon 14"), from the server's per-day counts. */
export function arrivalPoints(arrived: readonly number[], today: Date = new Date()): Array<{ at: string; value: number }> {
  return arrived.map((value, i) => {
    const day = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - (arrived.length - 1 - i)));
    return { at: day.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', timeZone: 'UTC' }), value };
  });
}
