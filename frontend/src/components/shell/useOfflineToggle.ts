/**
 * @file useOfflineToggle.ts
 * @description The manual offline-mode switch, a row in the pane foot: turns offline mode on or off in the settings, and when turning it on from a view that needs the network lands the Reading section on Read later.
 * Used by: the pane foot.
 */
import { useCallback } from 'react';
import { useSettingsStore } from '@/stores/settings';
import { useEntriesStore } from '@/stores/entries';
import { refreshConnectivityState } from '@/stores/connectivity';
import { useEffectiveOfflineState } from '@/hooks/useEffectiveOfflineState';
import type { ViewSelection } from '@/hooks/useViewNavigation';
import { selectionForRow } from './paneModel';

export function useOfflineToggle(onSelectView: (view: ViewSelection) => void) {
  const { effectiveOffline } = useEffectiveOfflineState();
  const setOfflineMode = useSettingsStore((s) => s.setOfflineMode);

  const toggle = useCallback(() => {
    const next = !effectiveOffline;
    setOfflineMode(next);
    refreshConnectivityState();
    if (next) {
      const mt = useEntriesStore.getState().mediaType;
      const isOfflineView = mt === 'books' || mt === 'readlater';
      if (!isOfflineView) onSelectView(selectionForRow('readlater'));
    }
  }, [effectiveOffline, setOfflineMode, onSelectView]);

  return { offline: effectiveOffline, toggle };
}
