/**
 * @file Pills.tsx
 * @description The pills in Watch's bars: the Calm titles toggle (the `calmTitles` setting) and the Grid · List switch.
 * Used by: NewGrid, WatchLater, History, ChannelPage.
 */
import { LineIcon } from '@/icons/LineIcon';
import { useSettingsStore } from '@/stores/settings';

export function CalmPill() {
  const calm = useSettingsStore((s) => s.calmTitles);
  const set = useSettingsStore((s) => s.setCalmTitles);
  return (
    <button type="button" className="lh-tool wt-pill" aria-pressed={calm} onClick={() => set(!calm)} title="Calm titles lower shouting and show the original on hover" data-testid="calm-toggle">
      {calm ? <LineIcon name="check" size={14} /> : null}
      Calm titles
    </button>
  );
}

export type ListMode = 'grid' | 'list';

export function ModePill({ mode, onChange }: { mode: ListMode; onChange: (mode: ListMode) => void }) {
  return (
    <span className="wt-mode" role="group" aria-label="Layout">
      <button type="button" className="lh-tool wt-pill" aria-pressed={mode === 'grid'} onClick={() => onChange('grid')} data-testid="mode-grid">
        Grid
      </button>
      <button type="button" className="lh-tool wt-pill" aria-pressed={mode === 'list'} onClick={() => onChange('list')} data-testid="mode-list">
        List
      </button>
    </span>
  );
}
