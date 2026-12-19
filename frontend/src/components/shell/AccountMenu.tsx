/**
 * @file AccountMenu.tsx
 * @description Lighthouse's account button for the rail's foot (Frameer's `RailAccount` with Lighthouse's stores) and the same menu as a phone sheet for the More menu. The face is the person's avatar; the menu holds their name and e-mail ("Signed in with Yard" when Yard runs the accounts), the theme, "Your account" (Settings › Account), "Yard account ↗" when managed, and Sign out. Standalone shows the same without the Yard lines.
 * Used by: Rail (RailFoot `account`), ViewSheet (More).
 */
import { RailAccount, RailAccountMenu, type RailAccountProps } from '@frameer/shell';
import { useOpenSettings } from '@/components/settings/useSettingsRoute';
import { useAuthStore } from '@/stores/auth';
import { personHue } from '@/lib/personHue';
import { useSettingsStore } from '@/stores/settings';
import { PhoneSheet } from './mobile/PhoneSheet';

function useAccountProps(): RailAccountProps {
  const user = useAuthStore((s) => s.user);
  const username = useAuthStore((s) => s.username);
  const logout = useAuthStore((s) => s.logout);
  const theme = useSettingsStore((s) => s.theme);
  const setTheme = useSettingsStore((s) => s.setTheme);
  const openSettings = useOpenSettings();
  const yardUrl = user?.yard_url ? user.yard_url.replace(/\/+$/, '') : '';
  return {
    person: { name: user?.name || user?.username || username || 'Account', email: user?.email, hue: personHue(user?.id ?? '') },
    theme,
    onTheme: setTheme,
    onYourAccount: () => openSettings('account'),
    onSignOut: () => {
      logout();
      window.location.href = '/login';
    },
    managed: Boolean(yardUrl),
    yardAccountHref: yardUrl ? `${yardUrl}/account` : undefined,
  };
}

/** The rail's account button and its popover. */
export function AccountMenu() {
  return <RailAccount {...useAccountProps()} />;
}

/** The same menu as a phone sheet (the More menu opens it). */
export function AccountSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const props = useAccountProps();
  return (
    <PhoneSheet open={open} onClose={onClose} label="Account">
      <div className="lh-sheet-head">
        <h2>Account</h2>
      </div>
      <div style={{ padding: '0 8px 12px' }}>
        <RailAccountMenu {...props} close={onClose} />
      </div>
    </PhoneSheet>
  );
}
