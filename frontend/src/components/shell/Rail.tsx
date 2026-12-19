/**
 * @file Rail.tsx
 * @description The 62 px rail, in order, drawn by Frameer's Rail: the Lighthouse mark (still), Search, the sections Today, Feeds, Listen, Watch (hidden in e-ink) and Books, a spacer, then Frameer's `RailFoot`: the app switcher (Frameer's AppSwitcher, drawn only when Yard told the app about other installed suite apps: `useSuiteApps` over `GET /api/suite/apps`), Settings and the account button last (Frameer's RailAccount: the person's avatar and its menu). Sync is the dot after the title (SyncStatus), not a rail picture. There is no divider after Search, so the rail reads mark, Search, sections. The current section is a paper circle with coral-ink icon (shell.css). Settings is a section like the others, with a route of its own: its entry is a link to `/settings`, current (`aria-current="page"`) while any Settings page shows; Resting the pointer on the rail opens the floating pane when the pane is tucked away (`hoverScope="rail"`). Today has no pane, so the show-sidebar button is absent there; the Today button's title carries the edition summary.
 * Used by: DesktopShell.
 */
import { AppSwitcher, Rail as FrameerRail, RailFoot, RailLink, RAIL_BUTTON, useSuiteApps, type RailSection } from '@frameer/shell';
import { api } from '@/api/client';
import { LineIcon } from '@/icons/LineIcon';
import { LighthouseMark } from '@/components/brand/LighthouseMark';
import { AccountMenu } from './AccountMenu';
import { useEditionSummary } from '@/stores/edition';
import { useModulesStore } from '@/stores/modules';
import { useSettingsStore } from '@/stores/settings';
import { SECTION_SELECTION, TODAY_ICON, type SectionId } from './paneModel';
import { usePane } from './usePane';
import { useSettingsRoute } from '@/components/settings/useSettingsRoute';
import type { ViewSelection } from '@/hooks/useViewNavigation';

const ICON = 22;

const loadSuiteApps = () => api.getSuiteApps();

const SECTIONS: { id: SectionId; label: string; line: RailSection['line'] }[] = [
  { id: 'today', label: 'Today', line: TODAY_ICON },
  { id: 'feeds', label: 'Feeds', line: 'feeds' },
  { id: 'listen', label: 'Listen', line: 'listen' },
  { id: 'watch', label: 'Watch', line: 'watch' },
  { id: 'books', label: 'Books', line: 'books' },
];

const SETTINGS: RailSection = { id: 'settings', label: 'Settings', line: 'settings', to: '/settings', title: 'Settings (,)' };

interface RailProps {
  /** The current view's section; null while Settings shows (its own entry is current then). */
  section: SectionId | null;
  onSelectView: (view: ViewSelection) => void;
  onOpenSearch: () => void;
}

export function Rail({ section, onSelectView, onOpenSearch }: RailProps) {
  const settingsOpen = useSettingsRoute().open;
  const pane = usePane();
  const { docked, forced, none, open, toggle } = pane;
  const edition = useEditionSummary();
  const booksEnabled = useModulesStore((s) => s.modules.books);
  const einkMode = useSettingsStore((s) => s.einkMode);
  // The mark lands on Today ("go to Today"); Feeds lands on All feeds.
  const suiteApps = useSuiteApps(loadSuiteApps);
  const select = (id: SectionId) => onSelectView(SECTION_SELECTION[id]);

  // Today and Feeds stay offline: Today keeps its edition and Read later keeps its copies.
  const sections: RailSection[] = SECTIONS.filter((s) => {
    if (s.id === 'today' || s.id === 'feeds' || s.id === 'listen') return true;
    if (s.id === 'watch') return !einkMode;
    return booksEnabled;
  }).map((s) => ({
    id: s.id,
    label: s.label,
    line: s.line,
    title: s.id === 'today' && edition.detail ? `Today · ${edition.detail}` : s.label,
    onSelect: () => select(s.id),
  }));

  const showPaneLabel = forced ? 'Show sidebar (⌘\\)' : 'Keep sidebar open (⌘\\)';
  const leading = (
    <>
      <button type="button" className={RAIL_BUTTON} onClick={onOpenSearch} aria-label="Search, ⌘K" title="Search (⌘K)" aria-haspopup="dialog">
        <LineIcon name="search" size={ICON} />
      </button>
      {docked || none ? null : (
        // The pane is tucked away: this shows it over the stage (or docks it again when you minimised it), for touch too, where there is no hover.
        <button type="button" className={RAIL_BUTTON} onClick={toggle} aria-label={showPaneLabel} title={showPaneLabel} aria-expanded={forced ? open : undefined} data-testid="rail-show-pane">
          <LineIcon name="panel" size={ICON} />
        </button>
      )}
    </>
  );

  return (
    <FrameerRail
      mark={<LighthouseMark size={38} />}
      markLabel="Lighthouse, go to Today"
      onMark={() => select('today')}
      sections={sections}
      activeId={section}
      leading={leading}
      hover={pane.hover}
      hoverScope="rail"
      iconSize={ICON}
      footer={
        <RailFoot
          apps={<AppSwitcher current="lighthouse" apps={suiteApps} />}
          // A real link: current (aria-current="page") on every Settings page.
          settings={<RailLink section={SETTINGS} active={settingsOpen} size={ICON} />}
          account={<AccountMenu />}
        />
      }
    />
  );
}
