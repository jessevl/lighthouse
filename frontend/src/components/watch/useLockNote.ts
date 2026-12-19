/**
 * @file useLockNote.ts
 * @description The one-time note on a phone: a video pauses when the screen locks. Shown once per device (the declared key KEYS.videoLockNote is set the first time it shows); never when storage is blocked.
 * Used by: VideoPage.
 */
import { useEffect, useState } from 'react';
import { KEYS } from '@/lib/storage-keys';

export function useLockNote(phone: boolean): [boolean, () => void] {
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!phone) return;
    try {
      if (localStorage.getItem(KEYS.videoLockNote)) return;
      localStorage.setItem(KEYS.videoLockNote, '1');
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reads and marks a once-only note in localStorage (an external store), so it cannot run in render
      setShow(true);
    } catch {
      /* storage blocked: say nothing rather than every time */
    }
  }, [phone]);
  return [show, () => setShow(false)];
}
