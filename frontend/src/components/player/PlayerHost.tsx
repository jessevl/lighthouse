/**
 * @file PlayerHost.tsx
 * @description Mounted once for the whole app (inside ListenEngine): registers the episode and story engines, starts the controller (the last item comes back paused, Up next loads, the sleep timer and position saving run), keeps the downloads in step with Up next, wires the Media Session, and on a phone mounts the Now playing sheet. It draws nothing on the desktop; the band and the capsule are drawn by the shells.
 * Used by: components/tts/ListenEngine.
 */
import { useEffect } from 'react';
import { usePhoneShell } from '@/components/shell/usePhoneShell';
import { audioEngine } from '@/lib/player/audioEngine';
import { bootPlayer } from '@/lib/player/controller';
import { startDownloads } from '@/lib/player/downloads';
import { registerEngine } from '@/lib/player/engines';
import { usePlayerMediaSession } from '@/lib/player/mediaSession';
import { storyEngine } from '@/lib/player/storyEngine';
import { usePlayerStore } from '@/lib/player/store';
import { NowPlayingSheet } from './NowPlayingSheet';

export function PlayerHost() {
  const phone = usePhoneShell();

  useEffect(() => {
    usePlayerStore.setState({ phone });
    if (!phone) usePlayerStore.setState({ sheetOpen: false });
  }, [phone]);

  useEffect(() => {
    const unregister = [registerEngine(audioEngine), registerEngine(storyEngine)];
    const stopBoot = bootPlayer();
    const stopDownloads = startDownloads();
    return () => {
      stopDownloads();
      stopBoot();
      unregister.forEach((off) => off());
    };
  }, []);

  usePlayerMediaSession();
  return phone ? <NowPlayingSheet /> : null;
}
