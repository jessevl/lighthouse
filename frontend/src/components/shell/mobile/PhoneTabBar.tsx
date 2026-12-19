/**
 * @file PhoneTabBar.tsx
 * @description The phone navigation, Frameer's PhoneTabBar with Lighthouse's tabs: Today, Feeds, Listen, Watch and Books (Read later is a row in Feeds), each a button (`onSelect`). The current tab is coral; tapping it again scrolls the list to the top. Books hides when the books module is off; Watch hides in e-ink. The bar stays when the on-screen keyboard opens.
 * Used by: PhoneShell.
 */
import { PhoneTabBar as FrameerPhoneTabBar, type PhoneTab as FrameerTab } from '@frameer/shell';
import type { LineName } from '@/icons/LineIcon';
import { useModulesStore } from '@/stores/modules';
import { useSettingsStore } from '@/stores/settings';

export type PhoneTab = 'today' | 'feeds' | 'listen' | 'watch' | 'books';

const TABS: readonly { id: PhoneTab; label: string; icon: LineName }[] = [
  { id: 'today', label: 'Today', icon: 'today' },
  { id: 'feeds', label: 'Feeds', icon: 'feeds' },
  { id: 'listen', label: 'Listen', icon: 'listen' },
  { id: 'watch', label: 'Watch', icon: 'watch' },
  { id: 'books', label: 'Books', icon: 'books' },
];

interface PhoneTabBarProps {
  /** null while no tab is current (Settings). */
  activeTab: PhoneTab | null;
  onTabChange: (tab: PhoneTab) => void;
  onScrollToTop: () => void;
}

export function PhoneTabBar({ activeTab, onTabChange, onScrollToTop }: PhoneTabBarProps) {
  const booksEnabled = useModulesStore((s) => s.modules.books);
  const einkMode = useSettingsStore((s) => s.einkMode);
  const tabs: FrameerTab[] = TABS.filter((tab) => (tab.id !== 'books' || booksEnabled) && (tab.id !== 'watch' || !einkMode)).map((tab) => ({
    id: tab.id,
    label: tab.label,
    line: tab.icon,
    onSelect: () => onTabChange(tab.id),
  }));
  return <FrameerPhoneTabBar tabs={tabs} activeId={activeTab} onActiveTap={onScrollToTop} hideOnKeyboard={false} />;
}
