/**
 * AppLayout Component
 * Main application layout: the desktop shell or the phone layout.
 *
 * Desktop: the shell in components/shell (rail, pane, stage, docked bar).
 *
 * Phone layout (components/shell/mobile): header and large title, the five-tab bar, sheets, the full-screen reader.
 */

import type { ReactNode } from 'react';
import { useIsMobile } from '@frameer/shell/useShellMode';
import { ViewTransition } from './ViewTransition';
import { useBooksStore } from '@/stores/books';
import { PhoneShell } from '@/components/shell/mobile/PhoneShell';
import { DesktopShell, type DesktopShellActions } from '@/components/shell/DesktopShell';
import { useSettingsRoute } from '@/components/settings/useSettingsRoute';

// The phone tab bar's tabs
export type NavTab = 'today' | 'feeds' | 'listen' | 'watch' | 'books';

interface AppLayoutProps {
  list: React.ReactNode;
  reader?: React.ReactNode;
  // Header props
  headerTitle?: string;
  headerIcon?: React.ReactNode;
  onRefresh?: () => void;
  // Media type for full-width layout
  mediaType?: 'all' | 'books';
  // Mobile navigation
  /** null while Settings shows: no tab is current. */
  activeTab?: NavTab | null;
  onTabChange?: (tab: NavTab) => void;
  onOpenSearch?: () => void;
  headerActions?: React.ReactNode;
  /** The desktop shell's wiring. The phone shell ignores it. */
  desktop?: {
    actions: DesktopShellActions;
    viewScopeKey: string;
    barActions?: ReactNode;
  };
}

export function AppLayout({
  list,
  reader,
  headerTitle,
  activeTab = 'today',
  onTabChange,
  headerActions,
  desktop,
}: AppLayoutProps) {
  // The phone shell below 768 px (width only, as the sister apps)
  const isMobile = useIsMobile();

  // Fullscreen viewer detection — hides nav chrome
  const isBookReaderOpen = useBooksStore(s => s.isReaderOpen);
  // A Settings page shows over an open book: the book waits under it, as the views do.
  const settingsOpen = useSettingsRoute().open;
  const isFullscreenReaderOpen = isBookReaderOpen && !settingsOpen;

  // =========================================================================
  // PHONE LAYOUT (components/shell/mobile): header, tab bar, sheets and the full-screen reader
  // =========================================================================
  if (isMobile && desktop) {
    return (
      <PhoneShell
        list={list}
        reader={reader}
        activeTab={activeTab}
        onTabChange={onTabChange ?? (() => undefined)}
        actions={desktop.actions}
        headerActions={headerActions}
        fullscreen={isFullscreenReaderOpen}
      />
    );
  }

  if (isFullscreenReaderOpen) {
    return (
      <div className="h-screen w-screen overflow-hidden bg-[var(--color-surface-app)]">
        <div className="h-full overflow-hidden relative">
          <ViewTransition transitionKey={headerTitle || 'home'}>
            {list}
          </ViewTransition>
        </div>
      </div>
    );
  }

  // =========================================================================
  // DESKTOP LAYOUT
  // =========================================================================
  // The full view (e-ink, lifted) is a slot of the shell itself, so no layout hides the shell for it.
  return desktop ? (
    <DesktopShell
      actions={desktop.actions}
      list={list}
      reader={reader}
      viewScopeKey={desktop.viewScopeKey}
      barActions={desktop.barActions}
    />
  ) : null;
}
