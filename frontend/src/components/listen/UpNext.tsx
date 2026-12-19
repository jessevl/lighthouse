/**
 * @file UpNext.tsx
 * @description Up next: a top band with what is on air, four pills and the radio desk's picture, then one ordered list of what plays after it (the band's item is not repeated in the list). Episodes and stories read aloud share it; drag a row (or use its grip with the arrow keys) to reorder; Play now, Move to top, Download (or Remove download) for an episode and Remove show on hover and focus. Each row says what is left at that show's speed and whether it is downloaded. The foot line says when the list ends and how much is downloaded. Finished items leave by themselves, so there is no Clear played.
 * What is loaded in the player sits at the top with its live position; its Play button pauses it.
 * Used by: ListenView.
 */
import { isTempId } from '@/lib/temp-id';
import { useEffect, useMemo, useRef } from 'react';
import { usePhoneShell } from '@/components/shell/usePhoneShell';
import { EmptyState } from '@/components/ui/EmptyState';
import { LineIcon } from '@/icons/LineIcon';
import { openNowPlaying, playQueueItem, togglePlay, usePlayerState } from '@/lib/player/api';
import { useMediaStore } from '@/stores/media';
import { useSettingsStore } from '@/stores/settings';
import type { QueueItem } from '@/types/api';
import { useDownloads } from '@/lib/player/downloads';
import { playNextOrder } from '@/lib/player/flow';
import { toastUndo, useToastsStore } from '@/stores/toasts';
import { DownloadButton } from './DownloadButton';
import { EpisodeMore } from './EpisodeMore';
import { useRowSwipe } from './useRowSwipe';
import { PlainArt, ShowArt } from './ShowArt';
import { OnAirBand } from './OnAirBand';
import { endsAround, formatSpan, itemSeconds, onAirOf, queueOrderWithBand, rowsBelowBand, secondsLeft, timeLeftLabel, whenLabel } from './model';
import { speedFor, useEnsureRules, useRulesStore } from './rules';
import { useNow } from './listenUi';
import { useRowReorder } from './useRowReorder';
import { ViewFrame } from './ViewFrame';

const plural = (n: number, one: string, many: string) => `${n.toLocaleString('en-GB')} ${n === 1 ? one : many}`;

export function UpNext() {
  const items = useMediaStore((s) => s.upNext);
  const newCount = useMediaStore((s) => s.summary?.listen.new ?? 0);
  const setView = useMediaStore((s) => s.setListenView);
  const rules = useRulesStore((s) => s.rules);
  const player = usePlayerState();
  const downloads = useDownloads();
  const wifiOnly = useSettingsStore((s) => s.downloadsWifiOnly);
  const now = useNow();
  const phone = usePhoneShell();

  useEffect(() => {
    void useMediaStore.getState().load('up_next');
    void useMediaStore.getState().refreshSummary();
  }, []);
  useEnsureRules(useMemo(() => [...new Set(items.map((i) => i.entry?.feed_id).filter((id): id is string => id != null))], [items]));

  const speedOf = (feedId: string) => speedFor(rules, feedId);
  const downloaded = useMemo(() => new Set(downloads.map((d) => d.entry_id)), [downloads]);
  const onAir = onAirOf(player, items, speedOf);

  const seconds = (item: QueueItem): number => {
    if (player.item?.id === item.id && player.duration > 0) return secondsLeft(player.duration, player.position, player.rate);
    return itemSeconds(item, speedOf);
  };
  const total = items.reduce((sum, item) => sum + seconds(item), 0);

  // What is loaded plays first: it leads the list even before the server's order catches up.
  const ordered = useMemo(() => {
    const at = items.findIndex((i) => i.id === player.item?.id);
    return at > 0 ? [items[at], ...items.slice(0, at), ...items.slice(at + 1)] : items;
  }, [items, player.item?.id]);
  // The band above shows the item on air, or the next episode, so the list starts after it: it is never said twice.
  const heroId = onAir ? (onAir.itemId ?? ordered.find((i) => i.entry_id === onAir.entry.id)?.id) : undefined;
  const rest = useMemo(() => rowsBelowBand(ordered, heroId), [ordered, heroId]);
  const ids = rest.map((i) => i.id);
  // A reorder names the rows below the band; the band's item goes back in its own place.
  const reorder = useRowReorder(ids, (next) => void useMediaStore.getState().reorder('up_next', queueOrderWithBand(ordered, heroId, next)));

  const episodes = items.filter((i) => i.kind === 'episode');
  const downloadedCount = episodes.filter((i) => i.entry_id != null && downloaded.has(i.entry_id)).length;

  return (
    <ViewFrame
      icon="upnext"
      title="Up next"
      testId="listen-upnext"
      phoneMeta={onAir?.playing && onAir.entry.feed?.title ? `On air · ${onAir.entry.feed.title}` : undefined}
      meta={items.length ? `${plural(items.length, 'item', 'items')} · ${formatSpan(total)}` : undefined}
      actions={
        items.length ? (
          <button type="button" className="lh-tool" onClick={() => void useMediaStore.getState().clear('up_next')} title="Empty Up next (Undo puts it back)" data-testid="clear-upnext">
            Clear
          </button>
        ) : undefined
      }
      footLeft={<b>Up next</b>}
      footMiddle={items.length ? <span>Ends around {endsAround(now, total)} at your speeds</span> : undefined}
      footRight={episodes.length ? `${downloadedCount} of ${episodes.length} downloaded${wifiOnly ? ' · Wi-Fi only' : ''}` : undefined}
    >
      {onAir || items.length > 0 ? (
        <OnAirBand
          onAir={onAir}
          player={player}
          items={items}
          downloaded={downloaded}
          newCount={newCount}
          total={total}
          endsAt={endsAround(now, total)}
          downloadedCount={downloadedCount}
          episodeCount={episodes.length}
          now={now}
          phone={phone}
          onOpenNew={() => setView({ name: 'new' })}
          onOpenDownloaded={() => setView({ name: 'downloaded' })}
        />
      ) : null}
      {items.length === 0 && !onAir ? (
        <div className="lh-listen-empty">
          <EmptyState kind="queue" scene="radio" size="full" title="Nothing waiting" testId="listen-empty">
            Episodes you add to Up next play here, in order.
          </EmptyState>
        </div>
      ) : (
        <>
          <ul className="lh-listen-list" aria-label="Up next" {...reorder.containerProps}>
            {rest.map((item, index) => (
              <QueueRow
                key={item.id}
                item={item}
                index={index}
                loaded={player.item?.id === item.id}
                playing={player.item?.id === item.id && player.playing}
                live={player.item?.id === item.id && player.duration > 0 ? player.position / player.duration : null}
                chapter={player.item?.id === item.id ? player.chapter?.title : undefined}
                left={seconds(item)}
                downloaded={item.entry_id != null && downloaded.has(item.entry_id)}
                now={now}
                reorder={reorder}
              />
            ))}
          </ul>
          <div className="lh-listen-end">
            <span>That's everything.</span>
            {newCount > 0 ? (
              <span>
                {' '}
                {newCount.toLocaleString('en-GB')} more waiting in{' '}
                <button type="button" className="lh-listen-link" onClick={() => setView({ name: 'new' })}>
                  New
                </button>
              </span>
            ) : null}
          </div>
        </>
      )}
    </ViewFrame>
  );
}

interface QueueRowProps {
  item: QueueItem;
  index: number;
  /** Loaded in the player (playing or paused). */
  loaded: boolean;
  playing: boolean;
  /** The loaded item's live fraction. */
  live: number | null;
  chapter?: string;
  left: number;
  downloaded: boolean;
  now: number;
  reorder: ReturnType<typeof useRowReorder>;
}

function QueueRow({ item, index, loaded, playing, live, chapter, left, downloaded, now, reorder }: QueueRowProps) {
  const entry = item.entry;
  const feed = entry?.feed;
  const started = (entry?.progress?.seconds ?? 0) > 0 || loaded;
  const fraction = live ?? entry?.progress?.fraction ?? 0;
  const ready = !isTempId(item.id);
  const title = entry?.title || item.title;

  // A plain episode needs no tag: only what is different says so.
  const tag = playing ? 'Playing' : loaded ? 'Paused' : item.kind === 'story' ? 'Read aloud' : '';
  let meta: string;
  if (item.kind === 'story') {
    meta = `${feed?.title ?? 'A story'} · story from Feeds`;
  } else {
    const when = entry ? whenLabel(Date.parse(entry.published_at) || 0, now) : '';
    const inMin = entry?.progress?.seconds ? `${Math.max(1, Math.round(entry.progress.seconds / 60))} min in` : '';
    meta = [feed?.title, loaded && chapter ? chapter : when, loaded ? '' : inMin].filter(Boolean).join(' · ');
  }
  const label = timeLeftLabel(left, started);
  const row = useRef<HTMLLIElement>(null);
  const swipe = useMemo(
    () => ({
      next: () => {
        const q = useMediaStore.getState().upNext;
        void useMediaStore.getState().reorder('up_next', playNextOrder(q, item.id));
        useToastsStore.getState().push({ message: 'Plays next', durationMs: 3000 });
      },
      remove: () => {
        const before = useMediaStore.getState().upNext.map((i) => i.id);
        void useMediaStore.getState().remove(item.id);
        toastUndo('Removed from Up next', () => {
          if (!item.entry) return;
          // Back in its place: added, then put where it was.
          void useMediaStore.getState().add('up_next', item.kind, item.entry, 'last').then(() => {
            const q = useMediaStore.getState().upNext;
            const back = q.find((i) => i.entry_id === item.entry_id)?.id;
            if (back) void useMediaStore.getState().reorder('up_next', before.map((id) => (id === item.id ? back : id)));
          });
        });
      },
    }),
    [item],
  );
  useRowSwipe(row, swipe, true);

  return (
    <li
      ref={row}
      className="lh-listen-row"
      data-playing={loaded || undefined}
      data-kind={item.kind}
      data-testid="queue-row"
      {...reorder.rowProps(item.id, index)}
    >
      <button type="button" className="lh-listen-grip" aria-label={`Move ${title}. Arrow keys reorder.`} title="Drag to reorder" {...reorder.gripProps(item.id)}>
        <LineIcon name="grip" size={16} inherit />
      </button>
      <button type="button" className="lh-listen-main" disabled={!ready} onClick={() => (loaded ? openNowPlaying() : playQueueItem(item.id))} aria-label={loaded ? `Open Now playing: ${title}` : `Play ${title}`}>
        {item.kind === 'story' ? <PlainArt size={56} letter={feed?.title ?? title} /> : <ShowArt feed={feed} size={56} />}
        <span className="lh-listen-text">
          <span className={`lh-listen-title${item.kind === 'story' ? ' serif' : ''}`}>{title}</span>
          <span className="lh-listen-line">
            {tag ? <span className={`lh-listen-tag${loaded ? ' hot' : ''}`}>{tag}</span> : null}
            <span className="lh-listen-meta">{meta}</span>
          </span>
          {(fraction > 0 && fraction < 1) || loaded ? (
            <span className="lh-listen-prog" aria-hidden="true" data-live={loaded || undefined}>
              <i style={{ width: `${Math.round(fraction * 100)}%` }} />
            </span>
          ) : null}
        </span>
      </button>
      <span className="lh-listen-actions">
        {loaded ? (
          <button type="button" className="lh-listen-ico strong" aria-label={playing ? `Pause ${title}` : `Play ${title}`} title={playing ? 'Pause' : 'Play'} onClick={togglePlay}>
            <LineIcon name={playing ? 'pausesolid' : 'playsolid'} size={16} inherit />
          </button>
        ) : (
          <button type="button" className="lh-listen-ico strong" aria-label={`Play ${title} now`} title="Play now" disabled={!ready} onClick={() => playQueueItem(item.id)}>
            <LineIcon name="playsolid" size={16} inherit />
          </button>
        )}
        <button
          type="button"
          className="lh-listen-ico"
          aria-label={`Move ${title} to the top`}
          title="Move to top"
          onClick={() => void useMediaStore.getState().reorder('up_next', [item.id, ...useMediaStore.getState().upNext.filter((i) => i.id !== item.id).map((i) => i.id)])}
        >
          <LineIcon name="moveup" size={16} inherit />
        </button>
        {item.kind === 'episode' && entry ? <DownloadButton entry={entry} /> : null}
        {item.kind === 'episode' && entry ? <EpisodeMore entry={entry} /> : null}
        <button type="button" className="lh-listen-ico" aria-label={`Remove ${title} from Up next`} title="Remove from Up next" onClick={() => void useMediaStore.getState().remove(item.id)}>
          <LineIcon name="close" size={16} inherit />
        </button>
      </span>
      <span className="lh-listen-len" data-strong={loaded || undefined}>
        {downloaded ? <LineIcon name="download" size={14} label aria-label="Downloaded" /> : null}
        {label}
      </span>
    </li>
  );
}
