/**
 * @file TvFloat.tsx
 * @description Live TV away from its page: the floating window (FloatFrame, shared with videos) with the channel in
 * it, `[data-tv-slot="float"]` for TvHost. Its switches: Back to TV, Mute, and Stop; in the middle the previous
 * channel, Play and the next; at the foot the Live mark, the programme on now and how long it has left. Shows while a channel is tuned and the
 * TV page is not on screen; desktop only (the phone stops the TV when it leaves the page).
 * Used by: DesktopShell.
 */
import { FloatFrame } from '@/components/player/FloatPlayer';
import { LineIcon } from '@/icons/LineIcon';
import { tvEngine, useTvStore } from '@/lib/tv/engine';
import { leftText, nowNext } from '@/lib/tv/guide';
import { useEntriesStore } from '@/stores/entries';
import { useMediaStore } from '@/stores/media';
import { useSettingsStore } from '@/stores/settings';
import { useClock } from '@/hooks/useClock';
import './tv.css';

function backToTv(): void {
  useEntriesStore.getState().setFilter({ mediaType: 'watch', feedId: null, categoryId: null, starred: false, status: 'all' });
  useMediaStore.getState().setWatchView({ name: 'tvplay' });
}

export function TvFloat() {
  const channel = useTvStore((s) => s.channel);
  const playing = useTvStore((s) => s.playing);
  const muted = useTvStore((s) => s.muted);
  const target = useTvStore((s) => s.target);
  const inWatch = useEntriesStore((s) => s.mediaType === 'watch');
  const tvView = useMediaStore((s) => s.watchView.name === 'tvplay');
  const onPage = inWatch && tvView;
  const eink = useSettingsStore((s) => s.einkMode);
  const programmes = useTvStore((s) => (s.channel ? s.guide?.programmes[s.channel.id] : undefined));
  const now = useClock();
  if (!channel || onPage || eink) return null;
  const on = nowNext(programmes, now).now;
  return (
    <FloatFrame
      title={channel.name}
      what="Live broadcasts"
      playing={playing}
      slot="data-tv-slot"
      thumb={target !== 'float' ? channel.logo : null}
      onToggle={() => tvEngine.toggle()}
      testId="tv-float"
      ends={
        <>
          <button type="button" className="lh-float-btn" onClick={backToTv} aria-label="Back to TV" title="Back to TV" data-testid="tv-float-to-page">
            <LineIcon name="theater" size={17} inherit />
          </button>
          <button type="button" className="lh-float-btn" onClick={() => tvEngine.toggleMute()} aria-label={muted ? 'Unmute' : 'Mute'} title={muted ? 'Unmute' : 'Mute'} aria-pressed={muted}>
            <LineIcon name={muted ? 'volumeoff' : 'volume'} size={17} inherit />
          </button>
          <button type="button" className="lh-float-btn" onClick={() => tvEngine.stop()} aria-label={`Turn ${channel.name} off`} title="Turn off" data-testid="tv-float-close">
            <LineIcon name="close" size={16} inherit />
          </button>
        </>
      }
      mid={
        <>
          <button type="button" className="lh-float-btn" onClick={() => tvEngine.zap(-1)} aria-label="Previous channel" title="Previous channel">
            <LineIcon name="chevup" size={20} inherit />
          </button>
          <button type="button" className="lh-pbtn lh-pbtn-play" style={{ width: 46, height: 46 }} onClick={() => tvEngine.toggle()} aria-label={playing ? 'Pause' : 'Play'} title={playing ? 'Pause' : 'Play'}>
            <LineIcon name={playing ? 'pausesolid' : 'playsolid'} size={20} inherit />
          </button>
          <button type="button" className="lh-float-btn" onClick={() => tvEngine.zap(1)} aria-label="Next channel" title="Next channel">
            <LineIcon name="chevdown" size={20} inherit />
          </button>
        </>
      }
      foot={
        <span className="tv-float-foot">
          <span className="tv-live" data-on={playing || undefined}>Live</span>
          {on ? (
            <>
              <span className="tv-float-on" title={on.title}>{on.title}</span>
              <span className="tv-float-left">{leftText(on, now)}</span>
            </>
          ) : null}
        </span>
      }
    />
  );
}
