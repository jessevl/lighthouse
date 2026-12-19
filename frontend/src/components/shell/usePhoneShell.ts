/**
 * @file usePhoneShell.ts
 * @description Whether the phone layout is showing (a window under 768 px wide, as AppLayout decides; a tablet or unfolded phone gets the desktop shell). Listen and Watch draw their own bar on the desktop and a segmented row on the phone.
 * Used by: ListenView, WatchView.
 */
import { useIsMobile } from '@frameer/shell/useShellMode';

export function usePhoneShell(): boolean {
  const mobile = useIsMobile();
  return mobile;
}
