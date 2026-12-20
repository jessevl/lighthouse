/**
 * @file readerBar.ts
 * @description What the docked bar needs to know about the open story: the story, which toggles are on, and the actions the bar's buttons run. The desktop ArticleReader owns that state (reader view, listening, discussion) and publishes it here while it is mounted; the bar in the shell reads it.
 * It also holds which story is lifted into the full view. Used by: ArticleReader (publishes), DockedBar and StoryBar (read), DesktopShell and routes (lift).
 */
import { create } from 'zustand';
import { useEntriesStore } from '@/stores/entries';
import type { Entry } from '@/types/api';


export interface ReaderBarActions {
  previous: () => void;
  next: () => void;
  listen: () => void;
  toggleReaderView: () => void;
  /** Runs the extraction again for a story already in reader view. */
  refreshReaderView: () => void;
  /** Opens the story panel at the discussion, or closes it when it already shows there. */
  toggleDiscussion: () => void;
  /** Opens or closes the story panel (details and discussion). */
  toggleStoryPanel: () => void;
  /** Opens or closes the reading settings (text options only). */
  togglePanel: () => void;
  /** Keeps the story in Read later, or drops it. */
  toggleReadLater: () => void;
  toggleRead: () => void;
  share: () => void;
  openOriginal: () => void;
  close: () => void;
}

/** What a session may add. ArticleReader's set stays valid as it is; A separate type keeps `keyof ReaderBarActions` free of optional keys. */
export interface ReaderBarExtraActions {
  /** Lifts the story from the pane into the full view. */
  fullView?: () => void;
  /** Falls back to lib/listen-queue when absent. */
  queueListen?: () => void;
}

export interface ReaderBarSession {
  entry: Entry;
  hasPrevious: boolean;
  hasNext: boolean;
  isUnread: boolean;
  isReaderView: boolean;
  isLoadingReader: boolean;
  canUseReaderView: boolean;
  hasComments: boolean;
  isListening: boolean;
  /** The computer voice can read this story (Compass is there and speaks the story's language); Listen is not drawn otherwise. */
  canListen?: boolean;
  /** Listen was pressed and nothing plays yet (the article is fetched, the voice loads, the first words render). */
  isPreparingListen?: boolean;
  /** The story panel is open and showing the discussion. */
  discussionShown: boolean;
  /** Known once the discussion has loaded. */
  commentCount?: number;
  /** Where the bar is drawn; the docked bar is the pane. */
  surface?: 'pane' | 'full' | 'phone';
  /** The story was lifted from the pane into the full view. */
  lifted?: boolean;
  actions: ReaderBarActions & ReaderBarExtraActions;
}

interface ReaderBarState {
  session: ReaderBarSession | null;
  setSession: (session: ReaderBarSession) => void;
  /** Clears the session when it still belongs to `entryId` (the next story may already have taken over). */
  clearSession: (entryId: string) => void;
  /** The story lifted from the pane into the full view; null when none is. Prev and Next move it with `lift()`. */
  liftedEntryId: string | null;
  lift: (entryId: string) => void;
  drop: () => void;
}

export const useReaderBarStore = create<ReaderBarState>((set) => ({
  session: null,
  setSession: (session) => set({ session }),
  clearSession: (entryId) => set((s) => (s.session?.entry.id === entryId ? { session: null } : s)),
  liftedEntryId: null,
  lift: (entryId) => set({ liftedEntryId: entryId }),
  drop: () => set((s) => (s.liftedEntryId === null ? s : { liftedEntryId: null })),
}));

// A lift ends with the story or with the view it was lifted from; changing story keeps it.
type EntriesSnapshot = ReturnType<typeof useEntriesStore.getState>;
const filterKey = (s: EntriesSnapshot) => [s.feedId, s.categoryId, s.starred, s.status, s.mediaType].join('|');
useEntriesStore.subscribe((state, prev) => {
  if (useReaderBarStore.getState().liftedEntryId === null) return;
  if (state.selectedEntry === null || filterKey(state) !== filterKey(prev)) useReaderBarStore.getState().drop();
});
