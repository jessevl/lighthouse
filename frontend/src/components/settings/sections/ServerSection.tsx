/**
 * @file ServerSection.tsx
 * @description Settings › Server: the server this app talks to (its address and this app's version), Fetch all feeds (asks the server to check every feed now) and Hard refresh (reloads the app with its cached files cleared). For admins, how the server works, as server settings that save as they change: the scheduler (how often and how many feeds are checked, the intervals for busy and slow feeds, the longest back-off), the crawler (parallel requests, the pause between batches, the largest page stored) and the database (the cover cache's limit, vacuum after the cleanup).
 * Used by: SettingsPage (Server).
 */
import { useState } from 'react';
import { Group, Note, Row, SliderRow, SwitchRow } from '@frameer/settings';
import { api } from '@/api/client';
import { useIsAdmin } from '@/stores/auth';
import { SectionTitle } from '../ui';
import { asBool, useServerSettings } from '../useServerSettings';
import { APP_VERSION, serverHost } from '../serverInfo';
import { ActionRow, ResultNote, useResult } from './parts';

const minutes = (v: number) => `${v} min`;

export default function ServerSection() {
  const isAdmin = useIsAdmin();
  const server = useServerSettings();
  const [fetching, setFetching] = useState(false);
  const [result, setResult] = useResult();

  const fetchAll = async () => {
    setFetching(true);
    try {
      await api.refreshAllFeeds();
      setResult({ ok: true, text: 'Every feed is being checked' });
    } catch (err) {
      console.error('[settings] Fetch all feeds failed:', err);
      setResult({ ok: false, text: 'The server did not take it. Try again.' });
    } finally {
      setFetching(false);
    }
  };

  const hardRefresh = async () => {
    try {
      const registrations = await navigator.serviceWorker?.getRegistrations();
      if (registrations) await Promise.all(registrations.map((r) => r.unregister()));
      const names = await caches.keys();
      await Promise.all(names.map((name) => caches.delete(name)));
    } finally {
      window.location.reload();
    }
  };

  const num = (key: string, fallback: number) => Number(server.get(key, fallback));

  return (
    <>
      <SectionTitle title="Server" status={server.status} onRetry={server.retry} />
      {server.loadError ? <Note role="alert">{server.loadError}</Note> : null}

      <Group label="This server" foot={result ? <ResultNote result={result} /> : undefined}>
        <Row line="server" label="Connected to" hint="Set on the sign-in screen" value={<span className="font-mono text-[12.5px]">{serverHost()}</span>} />
        <Row line="info" label="Lighthouse" value={APP_VERSION} />
        <ActionRow line="refresh" label="Fetch all feeds" hint="Ask the server to check every feed now" action={fetching ? 'Asking…' : 'Fetch now'} busy={fetching} onAction={() => void fetchAll()} />
        <ActionRow line="sync" label="Hard refresh" hint="Reload the app and clear its cached files" action="Reload" onAction={() => void hardRefresh()} />
      </Group>

      {isAdmin ? (
        <>
          <Group title="Scheduler" foot="Changes save as you make them.">
            <SliderRow line="timer" label="Polling interval" hint="How often feeds are checked" value={num('scheduler.interval_minutes', 60)} min={5} max={240} step={5} format={minutes} onChange={(v) => server.set('scheduler.interval_minutes', v)} />
            <SliderRow line="feeds" label="Concurrent feeds" hint="Fetched in parallel per batch" value={num('scheduler.concurrency', 4)} min={1} max={20} onChange={(v) => server.set('scheduler.concurrency', v)} />
            <SliderRow line="activity" label="Active feed interval" hint="Fewest minutes between checks" value={num('scheduler.active_feed_interval', 15)} min={5} max={120} step={5} format={minutes} onChange={(v) => server.set('scheduler.active_feed_interval', v)} />
            <SliderRow line="sleep" label="Slow feed interval" hint="For feeds that rarely change" value={num('scheduler.slow_feed_interval', 360)} min={60} max={1440} step={30} format={minutes} onChange={(v) => server.set('scheduler.slow_feed_interval', v)} />
            <SliderRow line="alert" label="Error back-off limit" hint="Longest wait before retrying a failing feed" value={num('scheduler.error_max_backoff', 1440)} min={60} max={4320} step={60} format={minutes} onChange={(v) => server.set('scheduler.error_max_backoff', v)} />
          </Group>
          <Group title="Crawler">
            <SliderRow line="globe" label="Concurrent requests" hint="Most parallel fetches per feed" value={num('crawler.max_concurrent', 3)} min={1} max={10} onChange={(v) => server.set('crawler.max_concurrent', v)} />
            <SliderRow line="calclock" label="Request delay" hint="Pause between fetch batches" value={num('crawler.request_delay_ms', 500)} min={0} max={5000} step={100} format={(v) => `${v} ms`} onChange={(v) => server.set('crawler.request_delay_ms', v)} />
            <SliderRow line="file" label="Largest page stored" hint="Longer pages are cut off" value={num('crawler.max_content_length_kb', 512)} min={64} max={2048} step={64} format={(v) => `${v} KB`} onChange={(v) => server.set('crawler.max_content_length_kb', v)} />
          </Group>
          <Group title="Database">
            <SliderRow line="photos" label="File cache limit" hint="Cover pictures" value={num('cache.max_size_mb', 500)} min={50} max={5000} step={50} format={(v) => `${v} MB`} onChange={(v) => server.set('cache.max_size_mb', v)} />
            <SwitchRow line="database" label="Vacuum after cleanup" hint="Give disk space back after the retention cleanup" on={asBool(server.get('database.vacuum_on_cleanup', true), true)} onChange={(v) => server.set('database.vacuum_on_cleanup', v, true)} />
          </Group>
        </>
      ) : null}
    </>
  );
}
