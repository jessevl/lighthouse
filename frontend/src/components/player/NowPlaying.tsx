/**
 * @file NowPlaying.tsx
 * @description Now playing: a view of Listen, not an overlay. It opens in the stage like a story, with the same bar and foot line; the pane tucks, and the arrow or Esc takes you back to Up next. Left: the art, title, scrubber, controls and chapters. Right: the show notes in Literata with every timestamp a seek link; for a story, the story text with the spoken passage lit. No transcript in this round. Keys: Space, ← and → (15 and 30 s), [ and ] (speed), Esc (back). On a phone it shows the sheet's content in place. A video has no Now playing here: its page in Watch is where it plays, so this view hands over to it. The band stays away while this view is open (Band), so the controls are not drawn twice.
 * Used by: ListenView.
 */
import { closestOf } from '@/lib/event-target';
import { useEffect } from 'react';
import { EmptyState } from '@/components/ui/EmptyState';
import { FootLine } from '@/components/ui/FootLine';
import { StageBar } from '@/components/shell/StageBar';
import { usePhoneShell } from '@/components/shell/usePhoneShell';
import { StoryPassages, StorySections, VoiceChip } from '@/components/tts/NowPlayingPanel';
import { LineIcon } from '@/icons/LineIcon';
import { formatClock } from '@/lib/listen-passages';
import { shortDate } from '@/lib/utils';
import { nextChapter, previousChapter, setRate, skip, togglePlay, usePlayerChapters, usePlayerState } from '@/lib/player/api';
import { chapterIndexAt } from '@/lib/player/rules';
import { hasTranscript } from '@/lib/player/transcript';
import { usePlayerStore } from '@/lib/player/store';
import { SPEEDS, nearestSpeedIndex, useTTSStore } from '@/stores/tts';
import { useMediaStore } from '@/stores/media';
import '@/components/shell/media-views.css';
import { NowPlayingSheetBody } from './NowPlayingSheet';
import { ChapterList, NowTabs, PanelWait, ShowNotes } from './nowParts';
import { nowTabsFor, useDrawnTab, useNowTab } from './nowTabs';
import { Art, PlayButton, RatePill, Scrubber, SkipButton, SleepPill, timeLeftText } from './parts';
import { TranscriptPanel } from './TranscriptPanel';
import { backToVideo, usePlayerExtras } from './usePlayerExtras';
import './player.css';

const TYPING = 'input, textarea, select, [contenteditable="true"], [role="slider"], [role="menu"], [role="dialog"]';

/** The keys of the view: Space, ← →, [ ], Esc. */
function useNowPlayingKeys(back: () => void, active: boolean): void {
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (closestOf(e.target, TYPING)) return;
      switch (e.key) {
        case ' ':
          // A focused button takes Space itself.
          if (closestOf(e.target, 'button, a')) return;
          e.preventDefault();
          togglePlay();
          break;
        case 'ArrowLeft':
          e.preventDefault();
          skip(-15);
          break;
        case 'ArrowRight':
          e.preventDefault();
          skip(30);
          break;
        case '[':
        case ']': {
          const at = nearestSpeedIndex(usePlayerStore.getState().rate);
          setRate(SPEEDS[Math.max(0, Math.min(SPEEDS.length - 1, at + (e.key === ']' ? 1 : -1)))]);
          break;
        }
        case 'Escape':
          e.preventDefault();
          back();
          break;
        default:
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [back, active]);
}

function dateLabel(iso: string | undefined): string {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isNaN(t) ? '' : shortDate(new Date(t));
}

export function NowPlaying() {
  const phone = usePhoneShell();
  const player = usePlayerState();
  const chapters = usePlayerChapters();
  const setListenView = useMediaStore((s) => s.setListenView);
  const back = () => setListenView({ name: 'upnext' });
  const kind = player.kind;
  const reads = kind === 'story';
  const extras = usePlayerExtras(reads);
  useNowPlayingKeys(back, !phone && player.item !== null);
  // A video plays on its own page in Watch.
  const videoEntry = kind === 'video' ? player.entry : null;
  useEffect(() => {
    if (videoEntry) backToVideo(videoEntry);
  }, [videoEntry]);

  const tabs = nowTabsFor(!reads && chapters.length > 0, !reads && hasTranscript(player.entry));
  const [tab, setTab] = useNowTab(tabs);
  const drawn = useDrawnTab(tab);

  if (phone) {
    return (
      <div className="lh-media-view lh-media-phone" data-phone="true" data-phone-scroll="" data-compact="true">
        <NowPlayingSheetBody />
      </div>
    );
  }

  if (!player.item) {
    return (
      <div className="lh-media-view lh-np" data-testid="now-playing" data-phone="false">
        <StageBar icon={<LineIcon name="listen" size={20} />} title="Now playing" meta="Up next" onBack={back} />
        <div className="lh-media-body">
          <EmptyState kind="queue" scene="phones" size="full" title="Nothing is playing" testId="now-playing-empty">
            Pick an episode from Up next, or add one from a show.
          </EmptyState>
        </div>
      </div>
    );
  }

  const shown = player.entry;
  const title = shown?.title ?? player.item.title;
  const show = shown?.feed?.title ?? '';
  const left = timeLeftText(player.position, player.duration, player.rate);
  const minutes = player.duration > 0 ? `${Math.max(1, Math.round(player.duration / 60))} min` : '';
  // The show on a line of its own and the facts under it, so a long show name never wraps a separator to the head of a line.
  const sub = reads
    ? [show, "read aloud by your server's voice"].filter(Boolean).join(' · ')
    : [minutes, dateLabel(shown?.published_at)].filter(Boolean).join(' · ');
  const chapterAt = chapterIndexAt(chapters, player.position);

  const total = player.duration > 0 ? player.duration : 1;

  const prev = () => {
    if (kind === 'story') useTTSStore.getState().previousParagraph();
    else previousChapter();
  };
  const following = () => {
    if (kind === 'story') useTTSStore.getState().nextParagraph();
    else nextChapter();
  };

  return (
    <div className="lh-media-view lh-np" data-testid="now-playing" data-phone="false" data-kind={kind ?? undefined}>
      <StageBar
        icon={<LineIcon name="listen" size={20} />}
        title="Now playing"
        meta={`Up next › ${show || title}`}
        onBack={back}
        actions={
          <>
            <RatePill rate={player.rate} />
            <SleepPill player={player} />
          </>
        }
      />
      <div className="lh-np-body">
        <div className="lh-np-left">
          <div className="lh-np-head lh-np-head-big">
            <Art entry={shown} kind={kind} size={148} radius={20} />
            <span style={{ minWidth: 0 }}>
              <h2 className="lh-np-title" data-testid="now-playing-title">{title}</h2>
              {!reads && show ? <div className="lh-np-sub lh-np-show">{show}</div> : null}
              <div className="lh-np-sub">{sub}</div>
            </span>
          </div>
          <div className="lh-np-scrub">
            <Scrubber position={player.position} duration={player.duration} chapters={chapters} />
            <div className="lh-np-times">
              <span data-testid="listen-elapsed">{formatClock(player.position)}</span>
              <span data-testid="listen-left">{player.duration > 0 ? `−${formatClock(Math.max(0, (player.duration - player.position) / (player.rate || 1)))}` : ''}</span>
            </div>
          </div>
          <div className="lh-np-controls">
            <button type="button" className="lh-pbtn" aria-label={kind === 'story' ? 'Previous paragraph' : 'Previous chapter'} data-words="Previous" onClick={prev}>
              <LineIcon name="skipback" size={18} inherit />
            </button>
            <SkipButton seconds={15} />
            <PlayButton playing={player.playing} size={52} icon={20} />
            <SkipButton seconds={30} />
            <button type="button" className="lh-pbtn" aria-label={kind === 'story' ? 'Next paragraph' : 'Next chapter'} data-words="Next" onClick={following} data-testid="now-playing-next">
              <LineIcon name="skipforward" size={18} inherit />
            </button>
          </div>
          {kind === 'story' ? (
            <div className="lh-np-extras">
              <VoiceChip />
            </div>
          ) : null}
          {reads ? <StorySections html={shown?.content ?? ''} /> : null}
        </div>
        <div className="lh-np-right" data-tab={tab === 'transcript' ? 'transcript' : 'notes'}>
          {reads ? null : <NowTabs tabs={tabs} value={tab} onPick={setTab} />}
          {reads ? <StoryPassages /> : drawn === 'wait' ? <PanelWait /> : drawn === 'transcript' ? <TranscriptPanel /> : drawn === 'chapters' ? <ChapterList chapters={chapters} position={player.position} /> : player.entry ? <ShowNotes entry={player.entry} duration={player.duration} /> : null}
        </div>
      </div>
      <FootLine
        data-testid="now-playing-foot"
        left={
          <>
            <b style={{ color: 'var(--ink)', fontWeight: 600 }}>
              {reads
                ? extras.paragraph
                  ? `Paragraph ${extras.paragraph.at} of ${extras.paragraph.of}`
                  : 'Voicing on your server'
                : chapters.length > 0
                  ? `Chapter ${Math.max(1, chapterAt + 1)} of ${chapters.length}`
                  : show || 'Episode'}
            </b>
            {!reads && player.chapter ? <span style={{ marginLeft: 10 }}>{player.chapter.title}</span> : null}
          </>
        }
        middle={
          !reads && chapters.length > 1 ? (
            <span className="lh-np-foot-bars" aria-hidden="true">
              {chapters.map((chapter, i) => {
                const end = chapters[i + 1]?.t ?? total;
                return <i key={chapter.t} data-passed={i < chapterAt ? 'true' : undefined} data-on={i === chapterAt ? 'true' : undefined} style={{ flex: Math.max(1, end - chapter.t) }} />;
              })}
            </span>
          ) : undefined
        }
        right={left}
      />
    </div>
  );
}
