/**
 * @file NowPlayingSheet.tsx
 * @description Now playing on a phone: a sheet from the capsule with the controls at thumb height, speed and sleep a tap away, and the chapters or the show notes (the story text for a story) underneath. `NowPlayingSheetBody` is the content; `NowPlayingSheet` is the sheet the player host mounts on a phone.
 * Used by: PlayerHost (the sheet), NowPlaying (the body in place, if the Now playing view is open on a phone).
 */
import MobileSheet from '@frameer/components/ui/MobileSheet';
import { StoryPassages, VoiceChip } from '@/components/tts/NowPlayingPanel';
import { LineIcon } from '@/icons/LineIcon';
import { formatClock } from '@/lib/listen-passages';
import { nextChapter, previousChapter, usePlayerChapters, usePlayerState } from '@/lib/player/api';
import { hasTranscript } from '@/lib/player/transcript';
import { setSheetOpen, usePlayerStore } from '@/lib/player/store';
import { useTTSStore } from '@/stores/tts';
import { ChapterList, NowTabs, PanelWait, ShowNotes } from './nowParts';
import { nowTabsFor, useDrawnTab, useNowTab } from './nowTabs';
import { TranscriptPanel } from './TranscriptPanel';
import { Art, PlayButton, RatePill, Scrubber, SkipButton, SleepPill } from './parts';
import './player.css';

export function NowPlayingSheetBody() {
  const player = usePlayerState();
  const chapters = usePlayerChapters();
  const kind = player.kind;
  const reads = kind === 'story';
  const hasChapters = !reads && chapters.length > 0;
  const hasTr = !reads && hasTranscript(player.entry);
  const tabs = nowTabsFor(hasChapters, hasTr);
  const [showing, setPanel] = useNowTab(tabs);
  const drawn = useDrawnTab(showing);
  // With Notes, Chapters or Transcript open, the cover is a small header so the text gets the screen.
  const compact = !reads && tabs.length > 0;
  if (!player.item) return null;

  const shown = player.entry;
  const title = shown?.title ?? player.item.title;
  const show = shown?.feed?.title ?? '';
  const chapterLine = player.chapter ? `Chapter ${chapters.findIndex((c) => c.t === player.chapter?.t) + 1}, ${player.chapter.title}` : '';
  const sub = reads ? [show, 'read aloud'].filter(Boolean).join(' · ') : [show, chapterLine].filter(Boolean).join(' · ');

  return (
    <div className="lh-sheet-np" data-testid="now-playing" data-phone="true" data-kind={kind ?? undefined}>
      <div className="lh-np-head" data-compact={compact || undefined}>
        <Art entry={shown} kind={kind} size={compact ? 56 : 170} radius={compact ? 14 : 26} />
        <div className="lh-np-head-text">
          <h2 className="lh-np-title" data-testid="now-playing-title" style={compact ? undefined : { marginTop: 6 }}>{title}</h2>
          <div className="lh-np-sub">{sub}</div>
        </div>
      </div>
      <div className="lh-sheet-np-scrub">
        <Scrubber position={player.position} duration={player.duration} chapters={chapters} />
        <div className="lh-np-times">
          <span>{formatClock(player.position)}</span>
          <span>{player.duration > 0 ? `−${formatClock(Math.max(0, (player.duration - player.position) / (player.rate || 1)))}` : ''}</span>
        </div>
      </div>
      <div className="lh-np-controls">
        {reads ? (
          <button type="button" className="lh-pbtn" aria-label="Previous paragraph" data-words="Previous" onClick={() => useTTSStore.getState().previousParagraph()}>
            <LineIcon name="skipback" size={20} inherit />
          </button>
        ) : (
          <button type="button" className="lh-pbtn" aria-label="Previous chapter" data-words="Previous" onClick={previousChapter}>
            <LineIcon name="skipback" size={20} inherit />
          </button>
        )}
        <SkipButton seconds={15} size={26} />
        <PlayButton playing={player.playing} size={62} icon={22} />
        <SkipButton seconds={30} size={26} />
        <button
          type="button"
          className="lh-pbtn"
          aria-label={reads ? 'Next paragraph' : 'Next chapter'}
          data-words="Next"
          onClick={() => (reads ? useTTSStore.getState().nextParagraph() : nextChapter())}
        >
          <LineIcon name="skipforward" size={20} inherit />
        </button>
      </div>
      <div className="lh-sheet-np-chips">
        <RatePill rate={player.rate} />
        <SleepPill player={player} />
        {kind === 'story' ? <VoiceChip /> : null}
      </div>
      <NowTabs tabs={tabs} value={showing} onPick={setPanel} />
      <div className="lh-sheet-np-panel">
        {reads ? <StoryPassages /> : drawn === 'wait' ? <PanelWait /> : drawn === 'transcript' ? <TranscriptPanel /> : drawn === 'chapters' ? <ChapterList chapters={chapters} position={player.position} /> : player.entry ? <ShowNotes entry={player.entry} duration={player.duration} /> : null}
      </div>
    </div>
  );
}

export function NowPlayingSheet() {
  const open = usePlayerStore((s) => s.sheetOpen);
  const has = usePlayerState().item !== null;
  return (
    <MobileSheet isOpen={open && has} onClose={() => setSheetOpen(false)} title="Now playing" maxHeight="92vh">
      <NowPlayingSheetBody />
    </MobileSheet>
  );
}
