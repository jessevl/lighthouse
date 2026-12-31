/**
 * @file useAway.ts
 * @description The absence Today offers a "While you were away" digest for (lib/away), when the person sees AI
 * digests and Compass offers them now; else null. Read once per mount.
 * Used by: components/edition/TodayPills, TodayMore.
 */
import { useState } from 'react';
import { awayFrom } from '@/lib/away';
import { useAiCan, useAiShow } from '@/stores/ai';

export function useAway(): number | null {
  const show = useAiShow('digest');
  const can = useAiCan('digest');
  const [from] = useState(() => awayFrom());
  return show && can ? from : null;
}
