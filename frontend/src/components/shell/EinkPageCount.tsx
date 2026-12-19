/**
 * @file EinkPageCount.tsx
 * @description The "1 / 9" pill in the docked bar and the phone header while the e-ink list pages. Renders nothing outside e-ink or when no list is paging.
 * Used by: DockedBar, PhoneHeader.
 */
import { useEinkPagesStore } from '@/stores/einkPages';
import { useSettingsStore } from '@/stores/settings';

export function EinkPageCount() {
  const einkMode = useSettingsStore((s) => s.einkMode);
  const page = useEinkPagesStore((s) => s.page);
  const count = useEinkPagesStore((s) => s.count);
  if (!einkMode || count === 0) return null;
  return (
    <span className="lh-pagecount" data-testid="eink-page-count" aria-label={`Page ${page} of ${count}`}>
      {page} / {count}
    </span>
  );
}
