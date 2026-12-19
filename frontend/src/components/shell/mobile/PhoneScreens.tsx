/**
 * @file PhoneScreens.tsx
 * @description The phone screens that are not a plain entry list: Feeds is the Feeds pane full screen (All feeds, Read later, pinned feeds, folders and their feeds); picking a row shows that list.
 * Used by: PhoneShell.
 */
import { useCallback, useMemo } from 'react';
import { ReadingPane, type PaneActions } from '@/components/shell/panes';
import type { ViewSelection } from '@/hooks/useViewNavigation';
import { usePhoneStore } from './phoneStore';

/** The Feeds pane as a screen of its own. */
export function PhoneFeeds({ actions }: { actions: PaneActions }) {
  const setScreen = usePhoneStore((s) => s.setScreen);
  const onSelectView = useCallback(
    (view: ViewSelection) => {
      setScreen(null);
      actions.onSelectView(view);
    },
    [actions, setScreen],
  );
  const paneActions = useMemo(() => ({ ...actions, onSelectView }), [actions, onSelectView]);
  return (
    <div className="lh-phone-feeds content-below-header content-above-navbar" data-phone-scroll data-testid="phone-feeds">
      <ReadingPane actions={paneActions} />
    </div>
  );
}

