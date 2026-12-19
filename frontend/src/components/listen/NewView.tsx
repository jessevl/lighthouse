/**
 * @file NewView.tsx
 * @description New: a tray you empty. Episodes that arrived and nobody has decided about, grouped Today, Yesterday and This week. Each group's heading counts its episodes, as Watch's New does. A row reads like a row of Up next: the title, then the show and length, then two lines of notes. The focused row offers Up next (the one coral action), Play now and Skip as words, their keys in the tooltips and the foot line; the others carry two quiet icon buttons (Add to Up next, Skip) with tooltips. Keys while the list has focus: J and K move, Q puts the episode in Up next, Enter plays it, S skips it. Queue all and Skip all sit in the bar (Skip all can be undone). Skipping keeps an episode in its show's library. The sweep note says how many old ones moved on by themselves, with Undo.
 * Used by: ListenView.
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { api } from '@/api/client';
import { usePhoneShell } from '@/components/shell/usePhoneShell';
import { EmptyState } from '@/components/ui/EmptyState';
import { LineIcon } from '@/icons/LineIcon';
import { formatAge } from '@/lib/entry-meta';
import { enqueue, playNow } from '@/lib/player/api';
import { useMediaStore } from '@/stores/media';
import { useToastsStore } from '@/stores/toasts';
import type { Entry } from '@/types/api';
import { arrivedAt, formatSpan, groupByDay, plainNotes } from './model';
import { ShowArt } from './ShowArt';
import { EpisodeMore } from './EpisodeMore';
import { playNext } from './episodeQueue';
import { useEntryList, useNow } from './listenUi';
import { ViewFrame } from './ViewFrame';

const plural = (n: number, one: string, many: string) => `${n.toLocaleString('en-GB')} ${n === 1 ? one : many}`;

export function NewView() {
  const summary = useMediaStore((s) => s.summary);
  const list = useEntryList({ kind: 'show', media_state: 'new', order: 'published_at', direction: 'desc', limit: 200 }, 'new');
  const [focused, setFocused] = useState<string | null>(null);
  const [noteGone, setNoteGone] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  const now = useNow();
  const phone = usePhoneShell();

  useEffect(() => {
    void useMediaStore.getState().refreshSummary();
    // The list takes focus at once so J, K, Q, S and Enter work without a click.
    if (!document.activeElement || document.activeElement === document.body) bodyRef.current?.focus({ preventScroll: true });
  }, []);

  const groups = useMemo(() => groupByDay(list.entries, (e) => Date.parse(e.published_at) || arrivedAt(e), now), [list.entries, now]);
  const flat = useMemo(() => groups.flatMap((g) => g.items), [groups]);
  // On a phone nothing is focused until a row is tapped, so every row reads the same (the first would otherwise be framed and expanded at the top of the tray).
  const focusId = flat.some((e) => e.id === focused) ? focused : phone ? null : (flat[0]?.id ?? null);
  const totalSeconds = flat.reduce((sum, e) => sum + (e.duration ?? 0), 0);

  const leave = (ids: string[]) => list.setEntries((entries) => entries.filter((e) => !ids.includes(e.id)));

  const moveFocus = (delta: -1 | 1) => {
    const at = flat.findIndex((e) => e.id === focusId);
    const next = flat[Math.min(flat.length - 1, Math.max(0, at + delta))];
    if (next) {
      setFocused(next.id);
      bodyRef.current?.querySelector(`[data-entry-id="${next.id}"]`)?.scrollIntoView({ block: 'nearest' });
    }
  };
  const queue = (entry: Entry) => {
    enqueue('episode', entry, 'last');
    leave([entry.id]);
  };
  const play = (entry: Entry) => {
    playNow('episode', entry);
    leave([entry.id]);
  };
  const skip = (entry: Entry) => {
    leave([entry.id]);
    void useMediaStore.getState().setState(entry.id, 'skipped');
  };
  const queueAll = async () => {
    const all = [...flat];
    leave(all.map((e) => e.id));
    for (const entry of all) await useMediaStore.getState().add('up_next', 'episode', entry, 'last');
  };
  const skipAll = async () => {
    const all = [...flat];
    const ids = all.map((e) => e.id);
    leave(ids);
    try {
      await api.setMediaStateBulk(ids, 'skipped');
      void useMediaStore.getState().refreshSummary();
      useToastsStore.getState().push({
        message: `Skipped ${plural(ids.length, 'episode', 'episodes')}`,
        actionLabel: 'Undo',
        onAction: () => {
          void api.setMediaStateBulk(ids, 'new').then(() => {
            list.reload();
            void useMediaStore.getState().refreshSummary();
          });
        },
      });
    } catch {
      list.reload();
      useToastsStore.getState().push({ message: 'Could not skip those', durationMs: 4000 });
    }
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const target = event.target as HTMLElement;
    if (target.closest('input, textarea, [contenteditable="true"]')) return;
    const entry = flat.find((e) => e.id === focusId);
    const key = event.key.toLowerCase();
    // Enter on a real button is that button's own action.
    if (key === 'enter' && target.closest('button')) return;
    if (key === 'j' || key === 'arrowdown') moveFocus(1);
    else if (key === 'k' || key === 'arrowup') moveFocus(-1);
    else if (key === 'q' && entry) queue(entry);
    else if (key === 'n' && entry) {
      playNext(entry);
      leave([entry.id]);
    }
    else if (key === 's' && entry) skip(entry);
    else if (key === 'enter' && entry) play(entry);
    else return;
    event.preventDefault();
  };

  const sweep = summary?.last_sweep;
  const sweepRecent = sweep && sweep.count > 0 && now - sweep.at < 2 * 86_400_000 && !noteGone;
  const sweepWhen = sweep ? (new Date(sweep.at).getHours() < 12 && new Date(sweep.at).toDateString() === new Date(now).toDateString() ? 'this morning' : new Date(sweep.at).toDateString() === new Date(now).toDateString() ? 'today' : 'yesterday') : '';
  const undoSweep = async () => {
    if (!sweep) return;
    setNoteGone(true);
    try {
      await api.undoSweep(sweep.id);
      list.reload();
      void useMediaStore.getState().refreshSummary();
    } catch {
      setNoteGone(false);
      useToastsStore.getState().push({ message: 'Could not undo that', durationMs: 4000 });
    }
  };

  return (
    <ViewFrame
      icon="inbox"
      title="New"
      testId="listen-new"
      meta={flat.length ? `${plural(flat.length, 'episode', 'episodes')}${totalSeconds ? ` · ${formatSpan(totalSeconds)}` : ''}` : undefined}
      actions={
        flat.length ? (
          <>
            <button type="button" className="lh-tool" onClick={() => void queueAll()}>
              Queue all
            </button>
            <button type="button" className="lh-tool" onClick={() => void skipAll()}>
              Skip all
            </button>
          </>
        ) : undefined
      }
      footLeft={<b>New</b>}
      footMiddle={flat.length ? `${flat.length.toLocaleString('en-GB')} waiting · skipping keeps them in the library` : undefined}
      footRight={flat.length ? 'J K move · Q Up next · N play next · Enter play · S skip' : undefined}
      bodyProps={{ ref: bodyRef, tabIndex: 0, onKeyDown, 'aria-label': 'New episodes. J and K move, Q queues, S skips, Enter plays.' }}
    >
      {flat.length === 0 && !list.loading ? (
        <div className="lh-listen-empty">
          <EmptyState kind="caughtUp" scene="mat" size="full" title={list.failed ? 'Could not load New' : 'No new episodes'} testId="listen-empty">
            {list.failed ? 'Check your connection and try again.' : 'New episodes from the shows you follow arrive here.'}
          </EmptyState>
        </div>
      ) : (
        <div className="lh-listen-new">
          {groups.map((group) => (
            <section key={group.label} aria-label={group.label}>
              <div className="lh-listen-day lh-listen-dayhead">
                {group.label} <span className="lh-listen-day-n">{group.items.length.toLocaleString('en-GB')}</span>
              </div>
              {group.items.map((entry) => (
                <NewRow key={entry.id} entry={entry} focused={entry.id === focusId} onFocus={() => setFocused(entry.id)} onQueue={() => queue(entry)} onPlay={() => play(entry)} onSkip={() => skip(entry)} />
              ))}
            </section>
          ))}
          {sweepRecent && sweep ? (
            <div className="lh-listen-note" data-testid="sweep-note">
              <LineIcon name="recent" size={16} />
              <span>
                {plural(sweep.count, 'episode', 'episodes')} older than 14 days moved to their shows' libraries {sweepWhen}.
              </span>
              <button type="button" className="lh-tool small" onClick={() => void undoSweep()}>
                Undo
              </button>
            </div>
          ) : null}
        </div>
      )}
    </ViewFrame>
  );
}

interface NewRowProps {
  entry: Entry;
  focused: boolean;
  onFocus: () => void;
  onQueue: () => void;
  onPlay: () => void;
  onSkip: () => void;
}

function NewRow({ entry, focused, onFocus, onQueue, onPlay, onSkip }: NewRowProps) {
  const notes = plainNotes(entry.content);
  const length = entry.duration ? formatSpan(entry.duration) : '';
  return (
    <div className="lh-listen-ep" data-focused={focused || undefined} data-entry-id={entry.id} data-testid="new-row" onPointerDown={onFocus}>
      <ShowArt feed={entry.feed} size={56} />
      <span className="lh-listen-text">
        <span className="lh-listen-title">{entry.title}</span>
        <span className="lh-listen-meta">{[entry.feed?.title, length, formatAge(entry.published_at)].filter(Boolean).join(' · ')}</span>
        {notes ? <span className="lh-listen-desc">{notes}</span> : null}
        {focused ? (
          <span className="lh-listen-ep-actions">
            <button type="button" className="lh-listen-pill primary" onClick={onQueue} title="Add to Up next (Q)">
              <LineIcon name="upnext" size={15} inherit />
              Up next
            </button>
            <button type="button" className="lh-listen-pill" onClick={onPlay} title="Play now (Enter)">
              <LineIcon name="playsolid" size={13} inherit />
              Play now
            </button>
            <button type="button" className="lh-listen-pill quiet" onClick={onSkip} title="Skip: keep it in the show's library (S)">
              Skip
            </button>
            <EpisodeMore entry={entry} className="lh-listen-pill icon" />
          </span>
        ) : null}
      </span>
      {!focused ? (
        <span className="lh-listen-ep-quiet">
          <button type="button" className="lh-listen-ico" aria-label={`Add ${entry.title} to Up next`} title="Add to Up next (Q)" onClick={onQueue}>
            <LineIcon name="upnext" size={17} inherit />
            <span className="lh-listen-ico-label">Up next</span>
          </button>
          <button type="button" className="lh-listen-ico skip" aria-label={`Skip ${entry.title}`} title="Skip: keep it in the show's library (S)" onClick={onSkip}>
            <LineIcon name="close" size={16} inherit />
          </button>
          <EpisodeMore entry={entry} />
        </span>
      ) : null}
    </div>
  );
}
