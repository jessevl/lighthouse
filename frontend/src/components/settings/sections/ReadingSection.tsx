/**
 * @file ReadingSection.tsx
 * @description Settings › Reading: the reader defaults that are not typography. Full text: the full-page policy for new feeds (a server setting that saves itself; the three a feed has, lib/fetch-policy: Feed only, On open, Always) with "Apply to all feeds", which gives every feed the one picked, and, for admins, "Allow archive.today" (`modules.archive_today.enabled`), which shows Feed settings' switch that takes a feed's full text from archive.today's saved copies, so the module status is read again once it saves. The reader: how long its controls stay (the same value as E-ink's option on Appearance) and where typography lives (Aa in the reader). New views: their layout and how they open stories. Read later: remove once read. Today: the evening and weekend editions and the feed preferences (Fewer like this), the person's own, on the server.
 * Used by: SettingsPage (Reading).
 */
import { useEffect, useState } from 'react';
import { Group, Note, Row, SegmentedRow, SwitchRow } from '@frameer/settings';
import { useSettingsStore, type ListLayout, type OpenStories } from '@/stores/settings';
import { HIDE_CONTROLS_OPTIONS, hideControlsChoice } from '@/lib/reader-controls';
import { useEditionStore } from '@/stores/edition';
import { api } from '@/api/client';
import { useFeedsStore } from '@/stores/feeds';
import { useModulesStore } from '@/stores/modules';
import type { ContentFetchPolicy } from '@/types/api';
import { FETCH_POLICY_OPTIONS, fetchPolicyLabel, readFetchPolicy } from '@/lib/fetch-policy';
import { useIsAdmin } from '@/stores/auth';
import { SectionTitle } from '../ui';
import { asBool, useServerSettings } from '../useServerSettings';
import { ActionRow, ResultNote, segOptions, useResult } from './parts';

const LAYOUT_OPTIONS: ReadonlyArray<{ id: ListLayout; label: string }> = [
  { id: 'list', label: 'List' },
  { id: 'cards', label: 'Cards' },
];

const OPEN_OPTIONS: ReadonlyArray<{ id: OpenStories; label: string }> = [
  { id: 'beside', label: 'Beside' },
  { id: 'full', label: 'Full screen' },
];

export default function ReadingSection() {
  const server = useServerSettings(() => void useModulesStore.getState().fetchModules());
  const isAdmin = useIsAdmin();
  const readerToolbarHideDelay = useSettingsStore((s) => s.readerToolbarHideDelay);
  const setReaderToolbarHideDelay = useSettingsStore((s) => s.setReaderToolbarHideDelay);
  const defaultViewMode = useSettingsStore((s) => s.defaultViewMode);
  const setDefaultViewMode = useSettingsStore((s) => s.setDefaultViewMode);
  const defaultOpenMode = useSettingsStore((s) => s.defaultOpenMode);
  const setDefaultOpenMode = useSettingsStore((s) => s.setDefaultOpenMode);
  const readLaterRemoveOnRead = useSettingsStore((s) => s.readLaterRemoveOnRead);
  const setReadLaterRemoveOnRead = useSettingsStore((s) => s.setReadLaterRemoveOnRead);
  // Today's optional editions and feed preferences (Fewer like this) are the person's, on the server; Today's answer carries them.
  const todayMeta = useEditionStore((s) => s.meta);
  useEffect(() => {
    if (!useEditionStore.getState().meta) void useEditionStore.getState().ensureBound();
  }, []);
  const evening = todayMeta?.evening ?? false;
  const weekend = todayMeta?.weekend ?? false;
  const weighted = todayMeta?.weightedFeeds ?? 0;
  const setOptions = (o: { evening: boolean; weekend: boolean }) => void useEditionStore.getState().setOptions(o);
  const policy = readFetchPolicy(server.get<unknown>('user.feeds.default_content_fetch_policy', 'always'));
  const [applying, setApplying] = useState(false);
  const [applied, setApplied] = useResult();

  const applyToAll = async () => {
    setApplying(true);
    setApplied(null);
    try {
      const { updated } = await api.applyFetchPolicyToAllFeeds(policy);
      await useFeedsStore.getState().fetchFeeds();
      setApplied({ ok: true, text: `${updated} ${updated === 1 ? 'feed' : 'feeds'} now use ${fetchPolicyLabel(policy)}` });
    } catch {
      setApplied({ ok: false, text: 'Couldn’t change the feeds. Try again.' });
    } finally {
      setApplying(false);
    }
  };

  return (
    <>
      <SectionTitle title="Reading" status={server.status} onRetry={server.retry} />
      {server.loadError ? <Note role="alert">{server.loadError}</Note> : null}

      <Group title="Full text" foot={applied ? <ResultNote result={applied} /> : 'For new feeds, an OPML import included. Each feed can still have its own.'}>
        <SegmentedRow<ContentFetchPolicy>
          line="fullview"
          label="Fetch the full page"
          options={FETCH_POLICY_OPTIONS.map((o) => ({ id: o.value, label: o.label }))}
          value={policy}
          disabled={!server.loaded}
          onChange={(v) => {
            server.set('user.feeds.default_content_fetch_policy', v, true);
            setApplied(null);
          }}
        />
        <ActionRow line="feeds" label="Use it for every feed" hint="Replaces what each feed has now" action={applying ? 'Applying…' : 'Apply to all feeds'} busy={applying} disabled={!server.loaded} onAction={() => void applyToAll()} testId="fetch-policy-apply-all" />
        {isAdmin ? (
          <SwitchRow
            line="globe"
            label="Allow archive.today"
            hint="For sites Lighthouse cannot read; turned on per feed, only existing copies"
            on={asBool(server.get('modules.archive_today.enabled', false), false)}
            disabled={!server.loaded}
            onChange={(v) => server.set('modules.archive_today.enabled', v, true)}
          />
        ) : null}
      </Group>

      <Group title="The reader">
        <SegmentedRow
          line="readerview"
          label="Hide controls after"
          hint="How long the bars and page buttons stay"
          options={segOptions(HIDE_CONTROLS_OPTIONS)}
          value={String(hideControlsChoice(readerToolbarHideDelay))}
          onChange={(v) => setReaderToolbarHideDelay(Number(v))}
        />
        <Row line="typography" label="Typography" hint="Theme, columns, typeface and page colour" value="Aa in the reader" />
      </Group>

      <Group title="New views" foot="For a view that has no choice of its own yet.">
        <SegmentedRow<ListLayout> line="list" label="Layout" options={LAYOUT_OPTIONS} value={defaultViewMode} onChange={setDefaultViewMode} />
        <SegmentedRow<OpenStories> line="fullview" label="Open stories" options={OPEN_OPTIONS} value={defaultOpenMode} onChange={setDefaultOpenMode} />
      </Group>

      <Group title="Read later">
        <SwitchRow line="readlater" label="Remove once read" hint="A story leaves Read later when you finish it" on={readLaterRemoveOnRead} onChange={setReadLaterRemoveOnRead} />
      </Group>

      <Group title="Today">
        <SwitchRow line="moon" label="Evening edition" hint="At 17:00, the stories since the morning" on={evening} disabled={!todayMeta} onChange={(on) => setOptions({ evening: on, weekend })} />
        <SwitchRow line="edition" label="The Weekend on Saturdays" hint="The week's long reads and your Read later" on={weekend} disabled={!todayMeta} onChange={(on) => setOptions({ evening, weekend: on })} />
        <ActionRow
          line="fewer"
          label="Feed preferences"
          hint={weighted === 0 ? 'No feeds have fewer stories yet' : `Fewer stories from ${weighted} ${weighted === 1 ? 'feed' : 'feeds'}`}
          action="Reset"
          disabled={weighted === 0}
          onAction={() => void useEditionStore.getState().resetWeights()}
        />
      </Group>
    </>
  );
}
