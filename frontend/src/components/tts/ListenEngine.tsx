/**
 * @file ListenEngine.tsx
 * @description The one audio element for spoken stories, mounted once for the whole app. It plays the TTS store's current passage at the store's speed (the only place the speed is applied), reports the position back, and tells the store when a passage ends. It also mounts the player host (engines, Media Session, downloads, the phone's Now playing sheet); the band and the phone capsule are drawn by the shells.
 * Used by: routes/_app.tsx.
 */
import { useEffect, useRef } from 'react';
import { PlayerHost } from '@/components/player/PlayerHost';
import { setStoryAudio } from '@/lib/player/storyEngine';
import { useToastsStore } from '@/stores/toasts';
import { useTTSStore } from '@/stores/tts';

function onPlayError(error: unknown) {
  // The browser refused to start by itself (no gesture yet): stay paused, the play button starts it
  if (error instanceof DOMException && error.name === 'NotAllowedError') useTTSStore.getState().setPlaying(false);
}

export function ListenEngine() {
  const audioRef = useRef<HTMLAudioElement>(null);

  const url = useTTSStore((s) => (s.currentChunkIndex >= 0 ? s.chunks[s.currentChunkIndex]?.audioUrl : undefined));
  const isPlaying = useTTSStore((s) => s.isPlaying);
  const speed = useTTSStore((s) => s.speed);
  const seekRequest = useTTSStore((s) => s.seekRequest);

  // The sleep timer fades this element
  useEffect(() => {
    setStoryAudio(audioRef.current);
    return () => setStoryAudio(null);
  }, []);

  // Load the current passage
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (!url) {
      audio.pause();
      audio.removeAttribute('src');
      return;
    }
    audio.src = url;
    audio.playbackRate = speed;
    if (useTTSStore.getState().isPlaying) audio.play().catch(onPlayError);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a new source loads on `url` alone; speed and play state are read as they are then
  }, [url]);

  // Play and pause
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !url) return;
    if (isPlaying) {
      if (audio.paused) audio.play().catch(onPlayError);
    } else if (!audio.paused) {
      audio.pause();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reacts to the play flag alone; `url` has its own effect above
  }, [isPlaying]);

  // The speed is applied here, once; the voice always renders at 1x
  useEffect(() => {
    if (audioRef.current) audioRef.current.playbackRate = speed;
  }, [speed, url]);

  // A seek lands once the passage it points into has loaded
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !seekRequest) return;
    const apply = () => { audio.currentTime = seekRequest.offset; };
    if (audio.readyState >= 1) apply();
    else audio.addEventListener('loadedmetadata', apply, { once: true });
    return () => audio.removeEventListener('loadedmetadata', apply);
  }, [seekRequest]);

  return (
    <>
      <audio
        ref={audioRef}
        data-testid="listen-audio"
        onTimeUpdate={(e) => useTTSStore.getState().setPosition(e.currentTarget.currentTime)}
        onEnded={() => useTTSStore.getState().chunkEnded()}
        onError={() => {
          if (!audioRef.current?.getAttribute('src')) return;
          useTTSStore.getState().stop();
          useToastsStore.getState().push({ message: 'The voice stopped. Press Listen to try again.', durationMs: 5000 });
        }}
        style={{ display: 'none' }}
      />
      <PlayerHost />
    </>
  );
}
