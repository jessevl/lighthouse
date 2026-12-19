/**
 * @file ReadingClock.tsx
 * @description Mounts the reading clock once (lib/reading-activity). It draws nothing.
 * Used by: routes/__root.
 */
import { useEffect } from 'react';
import { startReadingActivity } from '@/lib/reading-activity';

export function ReadingClock() {
  useEffect(() => startReadingActivity(), []);
  return null;
}
