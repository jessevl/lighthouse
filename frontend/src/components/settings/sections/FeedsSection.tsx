/**
 * @file FeedsSection.tsx
 * @description Settings › Feeds: the person's feeds in numbers (feeds followed and how many are failing, stories with the unread ones and the new ones per day for two weeks as a small line, Read later), then OPML in and out, the filters (mute rules: what each hides or marks read, and where, with Add and Delete; the dialog is the one a story's menu opens) and "Hide puzzles and games", saving a link from any page (the bookmarklet), and for admins the NRC sign-in that unlocks NRC's full text (typed text with Save; the password is stored sealed and never shown again). Storage, retention and cleanup are on Storage.
 * Used by: SettingsPage (Feeds).
 */
import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Group, Note, ROW_BUTTON, Row, StatTile, StatTiles, StatsGroup, SwitchRow, TextRow } from '@frameer/settings';
import { LineIcon } from '@/icons/LineIcon';
import { api } from '@/api/client';
import { useFeedsStore } from '@/stores/feeds';
import { useMenusStore } from '@/stores/menus';
import { useIsAdmin } from '@/stores/auth';
import { MUTE_RULES_CHANGED, ruleSummary } from '@/lib/mute-rules';
import { bookmarkletHref } from '@/lib/save-link';
import type { LibraryStats, MuteRule } from '@/types/api';
import { SectionTitle } from '../ui';
import { asBool, useServerSettings } from '../useServerSettings';
import { useUnsavedText } from '../unsavedText';
import { ResultNote, arrivalPoints, useResult, useServerStats } from './parts';

function FeedStats({ library }: { library: LibraryStats | undefined }) {
  if (!library) return null;
  const week = library.arrived.slice(-7).reduce((a, b) => a + b, 0);
  return (
    <StatsGroup title="Your feeds" testId="feeds-stats">
      <StatTiles label="Your feeds in numbers">
        <StatTile line="feeds" label="Feeds" value={library.feeds.toLocaleString()} hint={library.failing > 0 ? `${library.failing} not answering` : 'All answering'} testId="stat-feeds" />
        <StatTile
          line="unread"
          label="Stories"
          value={library.stories.toLocaleString()}
          hint={`${library.unread.toLocaleString()} unread · ${week.toLocaleString()} new this week`}
          trend={library.arrived.length > 1 ? { points: arrivalPoints(library.arrived), label: 'New stories per day' } : undefined}
          testId="stat-stories"
        />
        <StatTile line="readlater" label="Read later" value={library.read_later.toLocaleString()} hint="Kept by the cleanup" testId="stat-readlater" />
      </StatTiles>
    </StatsGroup>
  );
}

function OpmlRow() {
  const [busy, setBusy] = useState<'export' | 'import' | null>(null);
  const [result, setResult] = useResult();
  const fileInput = useRef<HTMLInputElement>(null);
  const { fetchFeeds, fetchCategories } = useFeedsStore();

  const exportOpml = async () => {
    setBusy('export');
    setResult(null);
    try {
      const opml = await api.exportOPML();
      const url = URL.createObjectURL(new Blob([opml], { type: 'text/xml' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `lighthouse-feeds-${new Date().toISOString().split('T')[0]}.opml`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setResult({ ok: true, text: 'Exported' });
    } catch (err) {
      setResult({ ok: false, text: err instanceof Error ? err.message : 'Export failed' });
    } finally {
      setBusy(null);
    }
  };

  const importOpml = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.name.endsWith('.opml') && !file.name.endsWith('.xml')) {
      setResult({ ok: false, text: 'Choose an OPML or XML file' });
      return;
    }
    setBusy('import');
    setResult(null);
    try {
      await api.importOPML(await file.text());
      await Promise.all([fetchFeeds(), fetchCategories()]);
      setResult({ ok: true, text: 'Imported' });
    } catch (err) {
      setResult({ ok: false, text: err instanceof Error ? err.message : 'Import failed' });
    } finally {
      setBusy(null);
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  return (
    <Group title="Subscriptions" foot={result ? <ResultNote result={result} /> : undefined}>
      <Row
        line="importopml"
        label="Your feeds as OPML"
        hint="Move your subscriptions to or from another reader"
        control={
          <span className="flex flex-none gap-2">
            <button type="button" className={ROW_BUTTON} disabled={busy !== null} onClick={() => void exportOpml()}>
              {busy === 'export' ? 'Exporting…' : 'Export'}
            </button>
            <button type="button" className={ROW_BUTTON} disabled={busy !== null} onClick={() => fileInput.current?.click()}>
              {busy === 'import' ? 'Importing…' : 'Import'}
            </button>
            <input ref={fileInput} type="file" accept=".opml,.xml" onChange={(e) => void importOpml(e)} className="hidden" aria-label="Import OPML file" />
          </span>
        }
      />
    </Group>
  );
}

/** The mute rules: what each does and where, with Add and Delete. */
function Filters({ server }: { server: ReturnType<typeof useServerSettings> }) {
  const [rules, setRules] = useState<MuteRule[] | null>(null);
  const feeds = useFeedsStore((st) => st.feeds);
  const categories = useFeedsStore((st) => st.categories);
  useEffect(() => {
    const load = () => {
      api.getMuteRules().then(setRules, () => setRules([]));
    };
    load();
    window.addEventListener(MUTE_RULES_CHANGED, load);
    return () => window.removeEventListener(MUTE_RULES_CHANGED, load);
  }, []);
  const remove = (id: string) => {
    void api.deleteMuteRule(id).finally(() => window.dispatchEvent(new Event(MUTE_RULES_CHANGED)));
  };
  const nameOf = (r: MuteRule) =>
    r.scope === 'feed' ? feeds.find((f) => f.id === r.scope_id)?.title : r.scope === 'folder' ? categories.find((c) => c.id === r.scope_id)?.title : undefined;
  return (
    <Group title="Filters" foot="A word, a phrase or /regex/; also in a story's menu.">
      {(rules ?? []).map((r) => (
        <Row
          key={r.id}
          line="hide"
          label={r.pattern}
          hint={ruleSummary(r, nameOf(r))}
          control={
            <button type="button" className={ROW_BUTTON} aria-label={`Delete the filter ${r.pattern}`} onClick={() => remove(r.id)}>
              <LineIcon name="trash" inherit size={15} />
            </button>
          }
        />
      ))}
      <Row line="plus" label="Add a filter" hint="Hide stories or mark them read, everywhere, in a folder or one feed" onClick={() => useMenusStore.getState().requestMute({})} testId="add-filter" />
      <SwitchRow
        line="discussion"
        label="Hide puzzles and games"
        hint="Crosswords and games are never stored"
        on={asBool(server.get('user.filters.hide_puzzles', true), true)}
        onChange={(v) => server.set('user.filters.hide_puzzles', v, true)}
      />
    </Group>
  );
}

/** The bookmarklet to drag to the bookmarks bar, and where else a link can be shared from. */
function SaveFromAnywhere() {
  const link = useRef<HTMLAnchorElement>(null);
  // React refuses javascript: addresses in href, so the bookmarklet is set on the element itself.
  useEffect(() => {
    link.current?.setAttribute('href', bookmarkletHref(window.location.origin));
  }, []);
  return (
    <Group title="Saving links" foot="On a phone with Lighthouse installed, use Share and pick Lighthouse.">
      <Row
        line="readlater"
        label="Save a link from any page"
        hint="Drag the button to your bookmarks bar; on any page it saves to Read later"
        control={
          <a ref={link} className={`${ROW_BUTTON} cursor-grab gap-1.5`} draggable="true" onClick={(e) => e.preventDefault()} aria-label="Save to Lighthouse (drag this to your bookmarks bar)">
            <LineIcon name="readlater" inherit size={14} />
            Save to Lighthouse
          </a>
        }
      />
    </Group>
  );
}

/** The subscriber account that lets the server fetch the full text of NRC articles (admins). */
function NrcSignIn({ server }: { server: ReturnType<typeof useServerSettings> }) {
  const email = String(server.get('modules.nrc.email', ''));
  const passwordSet = String(server.get('modules.nrc.password', '')) !== '';
  return (
    <Group title="Sign-ins" foot="Stored on your server; the password is never shown again.">
      <TextRow
        line="mail"
        label="NRC e-mail"
        hint="Your NRC subscription, for NRC's full text"
        type="email"
        autoComplete="off"
        value={email}
        allowEmpty
        disabled={!server.loaded}
        useUnsaved={useUnsavedText}
        dirtyKey="nrc-email"
        onSave={(text) => server.set('modules.nrc.email', text, true)}
      />
      <TextRow
        line="key"
        label="NRC password"
        type="password"
        autoComplete="new-password"
        value=""
        display={passwordSet ? 'Saved' : 'Not set'}
        disabled={!server.loaded}
        useUnsaved={useUnsavedText}
        dirtyKey="nrc-password"
        onSave={(text) => server.set('modules.nrc.password', text, true)}
      />
    </Group>
  );
}

export default function FeedsSection() {
  const server = useServerSettings();
  const isAdmin = useIsAdmin();
  const { stats } = useServerStats();
  return (
    <>
      <SectionTitle title="Feeds" status={server.status} onRetry={server.retry} />
      {server.loadError ? <Note role="alert">{server.loadError}</Note> : null}
      <FeedStats library={stats?.library} />
      <OpmlRow />
      <Filters server={server} />
      <SaveFromAnywhere />
      {isAdmin ? <NrcSignIn server={server} /> : null}
    </>
  );
}
