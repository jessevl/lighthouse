/**
 * @file useKeyboardShortcuts.ts
 * @description The app's global keys (j/k, Enter, Esc, m, s, v, r, / and ⌘K, `,` for Settings, `?` for the shortcut sheet), the keys of an open story (useStoryShortcuts), and KEYBOARD_SHORTCUTS, the list the shortcut sheet shows. ⇧A lives in MenusHost, Today's page keys in useEditionKeys; the list names them too. Keys typed into a field do nothing but Esc. A key whose handler is left out is not taken: the page keeps its default (arrows scroll, Enter presses the focused button), as on a Settings page.
 * Used by: routes/_app.tsx, ArticleReader, ShortcutSheet.
 */

import { useBooksStore } from '@/stores/books';
import { useEffect, useLayoutEffect, useCallback, useRef } from 'react';

interface KeyboardShortcutsOptions {
  // Navigation
  onNextEntry?: () => void;
  onPreviousEntry?: () => void;
  onOpenEntry?: () => void;
  onCloseEntry?: () => void;

  // Entry Actions
  onToggleRead?: () => void;
  /** Read later on the open story (S, D). */
  onToggleReadLater?: () => void;
  onOpenInBrowser?: () => void;
  /** Mark everything above / below the open story read (Shift+K, Shift+J). */
  onMarkAboveRead?: () => void;
  onMarkBelowRead?: () => void;
  /** Flip the list between every story and unread only (U). */
  onToggleUnreadOnly?: () => void;
  onRefresh?: () => void;

  // Views
  onGoToUnread?: () => void;
  onGoToAll?: () => void;
  onGoToToday?: () => void;

  // Search & Settings
  onOpenSearch?: () => void;
  onOpenSettings?: () => void;
  onShowHelp?: () => void;

  // Global state
  enabled?: boolean;
}

export function useKeyboardShortcuts({
  onNextEntry,
  onPreviousEntry,
  onOpenEntry,
  onCloseEntry,
  onToggleRead,
  onToggleReadLater,
  onOpenInBrowser,
  onMarkAboveRead,
  onMarkBelowRead,
  onToggleUnreadOnly,
  onRefresh,
  onOpenSearch,
  onOpenSettings,
  onShowHelp,
  enabled = true,
}: KeyboardShortcutsOptions) {
  const handleKeyDown = useCallback((e: KeyboardEvent) => {
    // Don't handle shortcuts when typing in inputs
    const target = e.target as HTMLElement;
    if (
      target.tagName === 'INPUT' ||
      target.tagName === 'TEXTAREA' ||
      target.isContentEditable
    ) {
      // Allow Escape in inputs
      if (e.key !== 'Escape') return;
    }

    // Cmd/Ctrl + K for search
    if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
      e.preventDefault();
      onOpenSearch?.();
      return;
    }

    // Don't process other shortcuts if modifier keys are pressed (except Shift for capital letters)
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    const key = e.key.toLowerCase();
    // Takes the key only when there is something to do with it.
    const run = (handler: (() => void) | undefined) => {
      if (!handler) return;
      e.preventDefault();
      handler();
    };

    // Shift+K and Shift+J are the triage pair: everything above, everything below, marked read.
    if (e.shiftKey && (key === 'j' || key === 'k')) {
      run(key === 'k' ? onMarkAboveRead : onMarkBelowRead);
      return;
    }

    switch (key) {
      // Navigation
      case 'j':
      case 'arrowdown':
        run(onNextEntry);
        break;
      case 'k':
      case 'arrowup':
        run(onPreviousEntry);
        break;
      case 'enter':
      case 'o':
        if (!e.shiftKey) run(onOpenEntry);
        break;
      case 'escape':
      case 'h':
        run(onCloseEntry);
        break;

      // Entry Actions
      case 'm':
        run(onToggleRead);
        break;
      case 's':
      case 'd':
        if (e.key === 's' || e.key === 'd') run(onToggleReadLater);
        break;
      case 'v':
        run(onOpenInBrowser);
        break;
      case 'u':
        run(onToggleUnreadOnly);
        break;
      case 'r':
        run(onRefresh);
        break;

      // Search
      case '/':
        // In an open book `/` searches the book (the reader takes it).
        if (useBooksStore.getState().isReaderOpen) break;
        run(onOpenSearch);
        break;

      // Settings
      case ',':
        run(onOpenSettings);
        break;

      // Help
      case '?':
        run(onShowHelp);
        break;
    }

    // Handle G + letter combinations for navigation
    // This requires tracking the last key, simplified here
  }, [
    onNextEntry,
    onPreviousEntry,
    onOpenEntry,
    onCloseEntry,
    onToggleRead,
    onToggleReadLater,
    onOpenInBrowser,
    onMarkAboveRead,
    onMarkBelowRead,
    onToggleUnreadOnly,
    onRefresh,
    onOpenSearch,
    onOpenSettings,
    onShowHelp,
  ]);

  useEffect(() => {
    if (!enabled) return;

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [enabled, handleKeyDown]);
}

interface StoryShortcutsOptions {
  enabled?: boolean;
  onListen?: () => void;
  onToggleStory?: () => void;
  onToggleSettings?: () => void;
  /** F: lifts a pane story into the full view, or puts a lifted one back. */
  onFullView?: () => void;
}

/**
 * The keys of an open story: L listens, I shows or hides the story panel (details and discussion), T the reading settings, F lifts the story into the full view.
 * Next to useKeyboardShortcuts (j/k/m/s/v/Esc); the pane's own "[" and ⌘\ belong to the shell alone, so the pane toggles once.
 */
export function useStoryShortcuts({ enabled = true, onListen, onToggleStory, onToggleSettings, onFullView }: StoryShortcutsOptions) {
  const handlers = useRef({ onListen, onToggleStory, onToggleSettings, onFullView });
  useLayoutEffect(() => {
    handlers.current = { onListen, onToggleStory, onToggleSettings, onFullView };
  });

  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) return;
      switch (e.key.toLowerCase()) {
        case 'l':
          e.preventDefault();
          handlers.current.onListen?.();
          break;
        case 'i':
          e.preventDefault();
          handlers.current.onToggleStory?.();
          break;
        case 't':
          e.preventDefault();
          handlers.current.onToggleSettings?.();
          break;
        case 'f':
          e.preventDefault();
          handlers.current.onFullView?.();
          break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled]);
}

// The keyboard shortcut sheet (`?`, components/shell/ShortcutSheet) lists these, group by group, as docs/product.md does.
// `watch` marks the group e-ink leaves out (no Watch there).
export interface ShortcutGroup {
  category: string;
  watch?: boolean;
  shortcuts: { keys: string[]; description: string }[];
}

export const KEYBOARD_SHORTCUTS: ShortcutGroup[] = [
  { category: 'Everywhere', shortcuts: [
    { keys: ['⌘K', '/'], description: 'Search' },
    { keys: [','], description: 'Settings' },
    { keys: ['?'], description: 'Keyboard shortcuts' },
    { keys: ['⌘\\', '['], description: 'Show or hide the sidebar' },
    { keys: ['R'], description: 'Refresh feeds' },
    { keys: ['⇧A'], description: 'Mark the feed, folder or list read' },
  ]},
  { category: 'Lists and stories', shortcuts: [
    { keys: ['J', '↓'], description: 'Next story' },
    { keys: ['K', '↑'], description: 'Previous story' },
    { keys: ['Enter', 'O'], description: 'Open the story' },
    { keys: ['Esc', 'H'], description: 'Close the story' },
    { keys: ['M'], description: 'Mark read or unread' },
    { keys: ['S', 'D'], description: 'Read later' },
    { keys: ['V'], description: 'Open the original' },
    { keys: ['U'], description: 'Unread only, and back to every story' },
    { keys: ['⇧K'], description: 'Mark everything above this story read' },
    { keys: ['⇧J'], description: 'Mark everything below this story read' },
    { keys: ['⌘A'], description: 'Pick every story in the list' },
  ]},
  { category: 'Reading a story', shortcuts: [
    { keys: ['L'], description: 'Listen' },
    { keys: ['I'], description: 'Story details and discussion' },
    { keys: ['T'], description: 'Reading settings' },
    { keys: ['F'], description: 'Full view, and back to the pane' },
    { keys: ['←', '→', 'Space'], description: 'Turn the page (in pages)' },
  ]},
  { category: 'Today', shortcuts: [
    { keys: ['←', '→', 'Space', '⇧Space'], description: 'Turn the page' },
    { keys: ['[', ']'], description: 'Previous or next section' },
    { keys: ['1–9'], description: 'Open a story on the page' },
    { keys: ['Home', 'End'], description: 'The cover, the last page' },
  ]},
  { category: 'Listen', shortcuts: [
    { keys: ['J', 'K'], description: 'Move in New' },
    { keys: ['Q', 'Enter', 'S'], description: 'Queue, play, skip the row in New' },
    { keys: ['Space'], description: 'Play or pause (Now playing)' },
    { keys: ['←', '→'], description: 'Back 15 s, forward 30 s' },
    { keys: ['[', ']'], description: 'Slower, faster' },
  ]},
  { category: 'Watch', watch: true, shortcuts: [
    { keys: ['Space', 'K'], description: 'Play or pause' },
    { keys: ['J', 'L'], description: 'Back, forward 10 s' },
    { keys: ['←', '→'], description: 'Back, forward 5 s' },
    { keys: ['[', ']'], description: 'Slower, faster' },
    { keys: ['M', 'C'], description: 'Mute, captions' },
    { keys: ['T', 'F'], description: 'Theater or Default, full screen' },
  ]},
  { category: 'Books', shortcuts: [
    { keys: ['←', '↑', 'PageUp'], description: 'Previous page' },
    { keys: ['→', '↓', 'Space'], description: 'Next page' },
    { keys: ['Esc'], description: 'Close the book' },
  ]},
];
