/**
 * @file StorageSection.tsx
 * @description Settings › Storage: what takes up space and what is kept. On the server (admins): the database, the cover cache, the computer voice's cache and the books as tiles and as bars on one scale; a member sees their own stories and books. Keeping stories (admins, server settings that save themselves): how long, how many per feed, and Read later kept. On this device: what is saved offline (books, episodes, stories) and the changes waiting to sync, with Sync now and how many recent books stay offline. Maintenance: clear the server's cover cache and run the cleanup now (admins); the danger zone deletes the person's own stories older than a number of days, or everything saved on this device, each after its own confirmation.
 * Used by: SettingsPage (Storage).
 */
import { useEffect, useState } from 'react';
import { DangerConfirm, DangerRow, DangerZone, Group, Note, SliderRow, StatBars, StatTile, StatTiles, StatsGroup, StepperRow, SwitchRow } from '@frameer/settings';
import { api } from '@/api/client';
import { useIsAdmin } from '@/stores/auth';
import { useConnectivityStore } from '@/stores/connectivity';
import { useSettingsStore } from '@/stores/settings';
import { clearAllOffline, getOfflineStats, pruneRecentOfflineItems } from '@/lib/offline/blob-cache';
import { flushSyncQueue, getSyncQueueLength } from '@/lib/offline/sync-queue';
import type { ServerStats } from '@/types/api';
import { SectionTitle } from '../ui';
import { asBool, useServerSettings } from '../useServerSettings';
import { ActionRow, ResultNote, count, formatBytes, useResult, useServerStats } from './parts';

function ServerSpace({ stats, isAdmin }: { stats: ServerStats | null; isAdmin: boolean }) {
  if (!stats) return <Note role="status">Loading…</Note>;
  const books = stats.library?.books_bytes ?? 0;
  if (!isAdmin) {
    return (
      <StatsGroup title="Your library" testId="storage-stats">
        <StatTiles label="Your library in numbers">
          <StatTile line="unread" label="Stories" value={stats.database.entry_count.toLocaleString()} hint={count(stats.database.feed_count, 'feed')} />
          <StatTile line="books" label="Books" value={formatBytes(books)} hint={count(stats.library?.books ?? 0, 'book')} />
        </StatTiles>
      </StatsGroup>
    );
  }
  const speech = stats.cache.speech_bytes ?? 0;
  const db = stats.database.size_bytes;
  const covers = stats.cache.covers_bytes;
  const total = db + covers + speech + books;
  return (
    <StatsGroup title="On the server" testId="storage-stats" foot="Books count only yours; the database holds everyone's stories.">
      <StatTiles label="Space on the server" columns={3}>
        <StatTile line="database" label="In all" value={formatBytes(total)} hint="Database, caches and your books" testId="stat-total" />
        <StatTile line="unread" label="Your stories" value={stats.database.entry_count.toLocaleString()} hint={count(stats.database.feed_count, 'feed')} />
        <StatTile line="books" label="Your books" value={formatBytes(books)} hint={count(stats.library?.books ?? 0, 'book')} />
      </StatTiles>
      <StatBars
        label="What takes up space"
        format={formatBytes}
        testId="storage-bars"
        bars={[
          { id: 'db', label: 'Database', value: db, hint: 'Stories, feeds and settings', line: 'database' },
          { id: 'books', label: 'Books', value: books, hint: 'EPUB files', line: 'books' },
          { id: 'covers', label: 'Cover cache', value: covers, hint: 'Pictures', line: 'photos' },
          { id: 'speech', label: 'Voice cache', value: speech, hint: 'Spoken stories', line: 'speech' },
        ]}
      />
    </StatsGroup>
  );
}

function Keeping({ server }: { server: ReturnType<typeof useServerSettings> }) {
  return (
    <Group title="Keeping stories" foot="Stories with a highlight are always kept.">
      <SliderRow
        line="calclock"
        label="Keep stories for"
        value={Number(server.get('retention.max_age_days', 180))}
        min={7}
        max={730}
        format={(v) => `${v} days`}
        onChange={(v) => server.set('retention.max_age_days', v)}
      />
      <SliderRow
        line="feeds"
        label="Stories kept per feed"
        value={Number(server.get('retention.max_entries_per_feed', 500))}
        min={50}
        max={5000}
        step={50}
        format={(v) => v.toLocaleString()}
        onChange={(v) => server.set('retention.max_entries_per_feed', v)}
      />
      <SwitchRow
        line="readlater"
        label="Keep Read later stories"
        hint="Never deleted by the cleanup"
        on={asBool(server.get('retention.keep_starred', true), true)}
        onChange={(v) => server.set('retention.keep_starred', v, true)}
      />
    </Group>
  );
}

function ThisDevice({ onChanged }: { onChanged: () => void }) {
  const [stats, setStats] = useState(() => getOfflineStats());
  const [waiting, setWaiting] = useState(() => getSyncQueueLength());
  const [syncing, setSyncing] = useState(false);
  const isOnline = useConnectivityStore((s) => s.isOnline);
  const booksLimit = useSettingsStore((s) => s.recentOfflineBooksLimit);
  const setBooksLimit = useSettingsStore((s) => s.setRecentOfflineBooksLimit);
  const refresh = () => {
    setStats(getOfflineStats());
    setWaiting(getSyncQueueLength());
  };
  useEffect(() => {
    let live = true;
    pruneRecentOfflineItems('book', booksLimit)
      .then(() => live && (setStats(getOfflineStats()), setWaiting(getSyncQueueLength())))
      .catch((err) => console.error('[offline] prune failed:', err));
    return () => {
      live = false;
    };
  }, [booksLimit]);

  const sync = async () => {
    setSyncing(true);
    try {
      await flushSyncQueue();
    } catch (e) {
      console.error('[offline] sync failed:', e);
    } finally {
      setSyncing(false);
      refresh();
    }
  };
  const of = (type: string) => stats.byType[type] ?? { count: 0, bytes: 0 };
  return (
    <>
      <StatsGroup title="On this device" testId="device-stats">
        <StatTiles label="Saved on this device" columns={4}>
          <StatTile line="device" label="In all" value={formatBytes(stats.totalBytes)} hint={count(stats.count, 'item')} />
          <StatTile line="books" label="Books" value={formatBytes(of('book').bytes)} hint={count(of('book').count, 'book')} />
          <StatTile line="podcast" label="Episodes" value={formatBytes(of('podcast').bytes)} hint={count(of('podcast').count, 'episode')} />
          <StatTile line="unread" label="Stories" value={formatBytes(of('article').bytes)} hint={count(of('article').count, 'story', 'stories')} />
        </StatTiles>
      </StatsGroup>
      <Group>
        <ActionRow line="sync" label="Waiting to sync" hint="Changes made offline" value={String(waiting)} action={syncing ? 'Syncing…' : 'Sync now'} busy={syncing} disabled={waiting === 0 || !isOnline} onAction={() => void sync()} />
        <StepperRow line="books" label="Recent books kept offline" hint="0 turns automatic saving off" value={booksLimit} min={0} max={50} onChange={setBooksLimit} />
      </Group>
      <DeviceDanger stats={stats} onCleared={refresh} onChanged={onChanged} />
    </>
  );
}

/** The danger rows for this device and the person's own stories, last on the page. */
function DeviceDanger({ stats, onCleared, onChanged }: { stats: ReturnType<typeof getOfflineStats>; onCleared: () => void; onChanged: () => void }) {
  const [days, setDays] = useState(30);
  const [busy, setBusy] = useState<'older' | 'device' | null>(null);
  const [open, setOpen] = useState<'older' | 'device' | null>(null);
  const [result, setResult] = useResult();
  const deleteOlder = async () => {
    setBusy('older');
    try {
      const { deleted } = await api.cleanupOlderThan(days);
      setResult({ ok: true, text: `Deleted ${count(deleted, 'story', 'stories')}` });
      setOpen(null);
      onChanged();
    } catch (err) {
      setResult({ ok: false, text: err instanceof Error ? err.message : 'Failed to delete old stories' });
    } finally {
      setBusy(null);
    }
  };
  const clearDevice = async () => {
    setBusy('device');
    try {
      await clearAllOffline();
      setResult({ ok: true, text: 'Removed everything saved on this device' });
      setOpen(null);
    } catch (err) {
      console.error('[offline] clear failed:', err);
      setResult({ ok: false, text: 'Could not remove it' });
    } finally {
      setBusy(null);
      onCleared();
    }
  };
  return (
    <DangerZone foot={result ? <ResultNote result={result} /> : undefined} testId="storage-danger">
      <DangerRow line="trash" label="Delete your old stories" hint="Read later stays while it is kept" open={open === 'older'} onOpenChange={(o) => setOpen(o ? 'older' : null)}>
        <DangerConfirm consequence={`Your stories published more than ${days} days ago are deleted, with their progress. This cannot be undone.`} confirmLabel={`Delete stories older than ${days} days`} busy={busy === 'older'} busyLabel="Deleting…" onConfirm={() => void deleteOlder()}>
          <div className="-mx-3.5 rounded-2xl shadow-[0_0_0_1px_var(--line)]">
            <StepperRow label="Older than" unit="days" value={days} min={1} max={730} onChange={setDays} />
          </div>
        </DangerConfirm>
      </DangerRow>
      <DangerRow line="device" label="Remove everything on this device" hint={stats.count === 0 ? 'Nothing is saved here' : `${formatBytes(stats.totalBytes)} saved offline`} open={open === 'device'} onOpenChange={(o) => setOpen(o ? 'device' : null)}>
        <DangerConfirm consequence="Books, episodes and stories saved for offline use are removed from this device; they stay on the server." confirmLabel="Remove from this device" disabled={stats.count === 0} busy={busy === 'device'} busyLabel="Removing…" onConfirm={() => void clearDevice()} />
      </DangerRow>
    </DangerZone>
  );
}

function Maintenance({ onChanged }: { onChanged: () => void }) {
  const [busy, setBusy] = useState<'cache' | 'cleanup' | null>(null);
  const [result, setResult] = useResult();
  const run = async (key: 'cache' | 'cleanup', task: () => Promise<string>, failure: string) => {
    setBusy(key);
    setResult(null);
    try {
      setResult({ ok: true, text: await task() });
      onChanged();
    } catch (err) {
      setResult({ ok: false, text: err instanceof Error ? err.message : failure });
    } finally {
      setBusy(null);
    }
  };
  return (
    <Group title="Maintenance" foot={result ? <ResultNote result={result} /> : undefined}>
      <ActionRow line="photos" label="Server cache" hint="Covers the server keeps; they come back as needed" action={busy === 'cache' ? 'Clearing…' : 'Clear'} busy={busy === 'cache'} disabled={busy !== null} onAction={() => void run('cache', async () => `Cleared ${count((await api.clearCache()).deleted, 'cached file')}`, 'Failed to clear the cache')} />
      <ActionRow line="refresh" label="Cleanup" hint="Apply the limits above now, for everyone" action={busy === 'cleanup' ? 'Running…' : 'Run now'} busy={busy === 'cleanup'} disabled={busy !== null} onAction={() => void run('cleanup', async () => (await api.runCleanup(), 'Cleanup finished'), 'Failed to run the cleanup')} />
    </Group>
  );
}

export default function StorageSection() {
  const server = useServerSettings();
  const isAdmin = useIsAdmin();
  const { stats, reload } = useServerStats();
  return (
    <>
      <SectionTitle title="Storage" status={server.status} onRetry={server.retry} />
      {server.loadError ? <Note role="alert">{server.loadError}</Note> : null}
      <ServerSpace stats={stats} isAdmin={isAdmin} />
      {isAdmin ? <Keeping server={server} /> : null}
      {isAdmin ? <Maintenance onChanged={reload} /> : null}
      <ThisDevice onChanged={reload} />
    </>
  );
}
