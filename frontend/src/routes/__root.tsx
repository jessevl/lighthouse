/* eslint-disable react-refresh/only-export-components -- a route module exports Route next to its page component, as TanStack Router requires */
import { createRootRoute, Outlet, useNavigate } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { useAuthStore } from '@/stores/auth';
import { initConnectivity } from '@/stores/connectivity';
import { initFocusRefresh } from '@/lib/focus-refresh';
import { flushSyncQueue } from '@/lib/offline/sync-queue';
import { runReadLaterMigration } from '@/lib/read-later-migration';
import { useReadLaterStore } from '@/stores/readLater';
import { useFeedsStore } from '@/stores/feeds';
import { useEntriesStore } from '@/stores/entries';
import { ErrorScreen } from '@/components/layout/ErrorScreen';
import { OfflineBanner } from '@/components/layout/OfflineBanner';
import { ToastHost } from '@/components/ui/ToastHost';
import { VideoHost } from '@/components/watch/VideoHost';
import { LazyTvHost } from '@/components/tv/LazyTv';
import { MenusHost } from '@/components/ui/MenusHost';
import { ReadingClock } from '@/components/layout/ReadingClock';
import ThemeInitializer from '@/components/ThemeInitializer';
import { rememberReturn } from '@/lib/suite-flow';

function RootComponent() {
  const navigate = useNavigate();
  const { isAuthenticated, checkAuth } = useAuthStore();
  const [isChecking, setIsChecking] = useState(true);
  const offlineInitRef = useRef(false);

  useEffect(() => {
    const init = async () => {
      const isValid = await checkAuth();
      setIsChecking(false);
      
      // The dev-only icon gallery (/dev/icons) is viewable without signing in.
      const devRoute = import.meta.env.DEV && window.location.pathname.startsWith('/dev/');
      // The claim link (/claim/<secret>) is how a person gets their first password: no sign-in to send them to.
      const claimRoute = window.location.pathname.startsWith('/claim/') || window.location.pathname === '/suite/callback';
      if (!isValid && !devRoute && !claimRoute) {
        // A deep link survives the sign-in: Continue with Yard brings the person back to it.
        rememberReturn(window.location.pathname + window.location.search);
        navigate({ to: '/login', replace: true });
      }
    };
    init();
  }, [checkAuth, navigate]);

  // The server ended the session (a token it would not renew): back to sign-in. Queued changes stay in the sync queue.
  useEffect(() => {
    if (isChecking || isAuthenticated) return;
    const path = window.location.pathname;
    if (path === '/login' || path === '/suite/callback' || path.startsWith('/claim/') || (import.meta.env.DEV && path.startsWith('/dev/'))) return;
    rememberReturn(path + window.location.search);
    navigate({ to: '/login', replace: true });
  }, [isChecking, isAuthenticated, navigate]);

  // Initialise connectivity monitoring and focus-refresh (once, after auth)
  useEffect(() => {
    if (isChecking || !isAuthenticated || offlineInitRef.current) return;
    offlineInitRef.current = true;

    const cleanupConnectivity = initConnectivity(() => {
      // When coming back online, flush queued mutations, then finish the Read later merge if it waited for us.
      flushSyncQueue()
        .catch(() => {})
        .then(() => runReadLaterMigration())
        .catch(() => {});
    });

    // Flush once on startup too, in case the app was reopened while already online.
    // Then the Read later merge, a quiet sync 5 s later, and Remove once read.
    flushSyncQueue()
      .catch(() => {})
      .then(() => runReadLaterMigration())
      .catch(() => {});
    const syncTimer = window.setTimeout(() => {
      const sync = () => void useReadLaterStore.getState().sync();
      if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(sync, { timeout: 5000 });
      else sync();
    }, 5000);
    const cleanupRemoveOnRead = useReadLaterStore.getState().initRemoveOnRead();

    const cleanupFocus = initFocusRefresh({
      refreshEntries: () => useEntriesStore.getState().fetchEntries(false),
      refreshFeeds: () => useFeedsStore.getState().fetchFeeds(),
      refreshCounters: () => useFeedsStore.getState().fetchCounters(),
    });

    return () => {
      cleanupConnectivity();
      cleanupFocus();
      window.clearTimeout(syncTimer);
      cleanupRemoveOnRead();
      offlineInitRef.current = false;
    };
  }, [isChecking, isAuthenticated]);

  if (isChecking) {
    return (
      <>
        <ThemeInitializer />
        <div className="min-h-screen bg-[var(--color-surface-app)] flex items-center justify-center">
          <div className="text-[var(--color-text-secondary)]">Loading...</div>
        </div>
      </>
    );
  }

  return (
    <>
      <ThemeInitializer />
      <OfflineBanner />
      <ToastHost />
      <MenusHost />
      <ReadingClock />
      {/* The one layer that holds the YouTube iframe; it never moves in the DOM. */}
      <VideoHost />
      <LazyTvHost />
      <div className="animate-fade-in">
        <Outlet />
      </div>
    </>
  );
}

export const Route = createRootRoute({
  component: RootComponent,
  // A route that throws shows the lighthouse with its lamp out, not a blank page.
  errorComponent: ErrorScreen,
});
