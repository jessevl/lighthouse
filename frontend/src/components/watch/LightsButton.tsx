/**
 * @file LightsButton.tsx
 * @description The lights, in the bar of the two screen pages (the video page and Live broadcasts): one setting for
 * both (lib/youtube/layout), the same button, the same key (D). Lights up is the page as the theme draws it; lights
 * down is the same dark room in every theme (WatchView), with the picture's colours glowing round the screen. E-ink
 * has no lights, so no button.
 * Used by: components/watch/VideoPage, components/tv/TvView.
 */
import { LineIcon } from '@/icons/LineIcon';
import { useVideoLayout } from '@/lib/youtube/layout';
import { useSettingsStore } from '@/stores/settings';

export function LightsButton({ onToggle }: { onToggle?: () => void }) {
  const lights = useVideoLayout((s) => s.lights);
  const eink = useSettingsStore((s) => s.einkMode);
  if (eink) return null;
  const label = lights ? 'Lights up' : 'Lights down';
  return (
    <button type="button" className="lh-tool wt-lights" aria-pressed={lights} onClick={onToggle ?? (() => useVideoLayout.getState().toggleLights())} title={`${label} (D)`} data-testid="lights">
      <LineIcon name="lights" size={16} inherit />
      {label}
    </button>
  );
}
