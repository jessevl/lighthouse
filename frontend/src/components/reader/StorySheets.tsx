/**
 * @file StorySheets.tsx
 * @description The phone reader's bottom sheets: the actions sheet opened by More (a story header, then the MoreList rows, plus the feed row) and the sheet that holds the reading settings or the story's details. The sheets are plain PhoneSheets; ArticleReader owns when they open.
 * Used by: ArticleReader (phone).
 */
import { StoryMoreSheet } from '@/components/reader/MoreList';
import { ReadingPanel } from '@/components/reader/ReadingPanel';
import { StoryPanel } from '@/components/reader/StoryPanel';
import { PhoneSheet } from '@/components/shell/mobile/PhoneSheet';
import { entryPicture, formatAge } from '@/lib/entry-meta';
import { storyPanelTitle, type PanelKind, type StoryFocus } from '@/lib/reader-panel';
import { PHONE_HIDDEN } from '@/lib/story-actions';
import type { ReaderBarSession } from '@/stores/readerBar';
import type { Entry } from '@/types/api';
import '@/components/shell/mobile/phone-reader.css';

/** The sheet's story header: thumbnail, title and "Feed · age · N comments". */
function SheetStory({ session }: { session: ReaderBarSession }) {
  const { entry, hasComments, commentCount } = session;
  const picture = entryPicture(entry);
  const sub = [entry.feed?.title, formatAge(entry.published_at), hasComments && commentCount ? `${commentCount} comments` : null].filter(Boolean).join(' · ');
  return (
    <div className="lh-sheet-story">
      <span className="th" style={picture ? { backgroundImage: `url("${picture}")` } : undefined} aria-hidden="true" />
      <div>
        <div className="tt">{entry.title}</div>
        <div className="sub">{sub}</div>
      </div>
    </div>
  );
}

interface PhoneMoreSheetProps {
  open: boolean;
  session: ReaderBarSession;
  onOpenFeed?: (feedId: string) => void;
  onClose: () => void;
}

/** The actions sheet: the rows the phone capsule leaves out, then the rest of the More list. */
export function PhoneMoreSheet({ open, session, onOpenFeed, onClose }: PhoneMoreSheetProps) {
  return (
    <StoryMoreSheet
      open={open}
      header={<SheetStory session={session} />}
      session={session}
      hidden={PHONE_HIDDEN.filter((id) => (id === 'readerview' ? session.canUseReaderView : id === 'discussion' ? session.hasComments : true))}
      surface="phone"
      onOpenFeed={onOpenFeed}
      onClose={onClose}
    />
  );
}

interface PhonePanelSheetProps {
  kind: PanelKind;
  entry: Entry;
  content: string;
  readerLoaded: boolean;
  focus: StoryFocus | null;
  focusNonce: number;
  onClose: () => void;
}

/** The reading settings (the same card as the desktop's) or the story panel, in a sheet. */
export function PhonePanelSheet({ kind, entry, content, readerLoaded, focus, focusNonce, onClose }: PhonePanelSheetProps) {
  return (
    <PhoneSheet open onClose={onClose} label={kind === 'settings' ? 'Reading settings' : storyPanelTitle(focus)} tall={kind === 'story' && focus === 'discussion'}>
      {kind === 'settings' ? (
        <ReadingPanel onClose={onClose} />
      ) : (
        <StoryPanel entry={entry} content={content} readerLoaded={readerLoaded} focus={focus} focusNonce={focusNonce} onClose={onClose} />
      )}
    </PhoneSheet>
  );
}
