/**
 * @file layout.ts
 * @description The video page's layout, kept on this device (`KEYS.videoLayout`): `theater` (the default: the video spans the stage, the rest below it) or `default` (the video in a column, chapters and Next beside it). The controls on the video and the More menu switch it; the page reads it.
 * Also the lights (`KEYS.videoLights`): down dims the page round the video, as TV's lights do; the controls, the bar, the More menu and D switch them.
 * Used by: components/watch (VideoPage, VideoControls).
 */
import { create } from 'zustand';
import { KEYS } from '@/lib/storage-keys';

export type VideoLayout = 'theater' | 'default';

/** A stored value as a layout: anything but "default" is the theater. */
export const parseLayout = (raw: string | null | undefined): VideoLayout => (raw === 'default' ? 'default' : 'theater');

function read(): VideoLayout {
  try {
    return parseLayout(localStorage.getItem(KEYS.videoLayout));
  } catch {
    return 'theater';
  }
}

function readLights(): boolean {
  try {
    return localStorage.getItem(KEYS.videoLights) === '1';
  } catch {
    return false;
  }
}

interface LayoutState {
  layout: VideoLayout;
  setLayout: (layout: VideoLayout) => void;
  toggle: () => void;
  /** The lights are down. */
  lights: boolean;
  toggleLights: () => void;
}

export const useVideoLayout = create<LayoutState>((set, get) => ({
  layout: typeof window === 'undefined' ? 'theater' : read(),
  setLayout: (layout) => {
    set({ layout });
    try {
      localStorage.setItem(KEYS.videoLayout, layout);
    } catch {
      /* storage blocked: the choice lasts for this visit */
    }
  },
  toggle: () => get().setLayout(get().layout === 'theater' ? 'default' : 'theater'),
  lights: typeof window === 'undefined' ? false : readLights(),
  toggleLights: () => {
    const lights = !get().lights;
    set({ lights });
    try {
      if (lights) localStorage.setItem(KEYS.videoLights, '1');
      else localStorage.removeItem(KEYS.videoLights);
    } catch {
      /* storage blocked: the choice lasts for this visit */
    }
  },
}));
