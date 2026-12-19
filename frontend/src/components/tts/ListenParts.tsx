/**
 * @file ListenParts.tsx
 * @description The hook the phone shell uses to pad its lists: whether the player has anything to show (a loaded item, or Up next waiting).
 * Used by: PhoneShell.
 */
import { usePlayerState } from '@/lib/player/api';

export function useListenActive(): boolean {
  return usePlayerState().item !== null;
}
