/**
 * @file sound.ts
 * @description A show's sound options (trim silence, voice boost): the choice is kept as the show's rule ('' follows Settings, Listen and Watch), and the loaded episode changes at once.
 * Used by: components/player/SpeedSleepMenus, components/listen/ShowPage.
 */
import { api } from '@/api/client';
import type { FeedMediaRules } from '@/types/api';
import { syncSound } from './controller';
import { setCachedRules } from './showRules';
import { usePlayerStore } from './store';

export type SoundField = 'trim_silence' | 'voice_boost';

/** Keeps the choice for the loaded episode's show. */
export function setShowSound(field: SoundField, on: boolean): void {
  const s = usePlayerStore.getState();
  const feedId = s.entry?.feed_id;
  if (!feedId) return;
  const value = on ? 'on' : 'off';
  const optimistic = { ...(s.rules ?? ({} as FeedMediaRules)), [field]: value } as FeedMediaRules;
  usePlayerStore.setState({ rules: optimistic });
  setCachedRules(feedId, optimistic);
  syncSound();
  void api
    .updateFeedMedia(feedId, { [field]: value })
    .then((rules) => {
      setCachedRules(feedId, rules);
      if (usePlayerStore.getState().entry?.feed_id === feedId) usePlayerStore.setState({ rules });
    })
    .catch(() => {
      /* it holds for this session */
    });
}
