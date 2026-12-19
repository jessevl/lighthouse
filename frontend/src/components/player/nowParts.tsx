/**
 * @file nowParts.tsx
 * @description The parts of Now playing that the desktop view and the phone sheet both draw: the chapter list, the show notes with seek links, and the header with the art, title and a line under it.
 * `NowTabs` is the tab header both use (Notes, Chapters when the episode has them, Transcript when it has one); the last pick is kept per device.
 * Used by: NowPlaying, NowPlayingSheet.
 */
import { cleanArticle } from '@/lib/sanitize-html';
import { useMemo } from 'react';
import { formatClock } from '@/lib/listen-passages';
import { play, seekTo } from '@/lib/player/api';
import { notesToHtml } from '@/lib/player/notes';
import { chapterIndexAt } from '@/lib/player/rules';
import type { PlayerChapter } from '@/lib/player/types';
import type { Entry } from '@/types/api';
import type { NowTab } from './nowTabs';

export function ChapterList({ chapters, position }: { chapters: readonly PlayerChapter[]; position: number }) {
  const at = chapterIndexAt(chapters, position);
  if (chapters.length === 0) return null;
  return (
    <div className="lh-np-chapters" data-testid="now-playing-chapters">
      <div className="lh-np-kicker">Chapters</div>
      {chapters.map((chapter, i) => (
        <button
          key={`${chapter.t}-${i}`}
          type="button"
          className="lh-np-chapter"
          data-on={i === at ? 'true' : undefined}
          data-done={i < at ? 'true' : undefined}
          aria-current={i === at ? 'true' : undefined}
          onClick={() => {
            seekTo(chapter.t);
            play();
          }}
        >
          <span>{formatClock(chapter.t)}</span>
          <span>{chapter.title}</span>
        </button>
      ))}
    </div>
  );
}

/** The show notes in Literata; every timestamp seeks (and plays). */
export function ShowNotes({ entry, duration }: { entry: Entry; duration: number }) {
  const html = useMemo(() => cleanArticle(notesToHtml(entry.content ?? '', duration)), [entry.content, duration]);
  if (!html.replace(/<[^>]*>/g, '').trim()) return <p className="lh-np-empty">No show notes for this episode.</p>;
  return (
    <div
      className="lh-np-notes"
      data-testid="now-playing-notes"
      dangerouslySetInnerHTML={{ __html: html }}
      onClick={(e) => {
        const stamp = (e.target as HTMLElement).closest<HTMLElement>('[data-seek]');
        if (!stamp) return;
        seekTo(Number(stamp.dataset.seek));
        play();
      }}
    />
  );
}

const TAB_LABEL: Record<NowTab, string> = { notes: 'Notes', chapters: 'Chapters', transcript: 'Transcript' };

/** Sticky at the head of the right column (the desktop) and above the panel (the phone sheet). Hidden when there is only Notes. */
export function NowTabs({ tabs, value, onPick }: { tabs: readonly NowTab[]; value: NowTab; onPick: (tab: NowTab) => void }) {
  if (tabs.length < 2) return null;
  return (
    <div className="lh-np-tabs" role="group" aria-label="Notes, chapters or transcript">
      {tabs.map((t) => (
        <button key={t} type="button" className="lh-ppill" aria-pressed={value === t} onClick={() => onPick(t)} data-testid={t === 'transcript' ? 'transcript-tab' : `${t}-tab`}>
          {TAB_LABEL[t]}
        </button>
      ))}
    </div>
  );
}

/** What the panel shows for the one frame before it is built (see useDrawnTab): the same skeleton lines as a transcript that loads. */
export function PanelWait() {
  return (
    <div className="lh-xt-skel" aria-hidden="true" data-testid="now-panel-wait">
      {[88, 96, 72, 92, 64].map((w, i) => (
        <i key={i} style={{ width: `${w}%` }} />
      ))}
    </div>
  );
}
