/**
 * @file TvLogo.tsx
 * @description A channel's logo on a plate it shows on (lib/tv/logoTone): light logos on a dark plate, dark ones on a
 * light plate. The logo is iptv-org's, else the picture the channel's guide file gives (TvGuide.logos), else the
 * channel's initials. A guide picture whose tone cannot be measured (its host allows no reading) sits on the dark
 * plate: the services draw their marks in white.
 * Used by: components/tv (TvView, TvOverlay, TvGuideGrid).
 */
import { useTvStore } from '@/lib/tv/engine';
import { useLogoTone } from '@/lib/tv/logoTone';
import type { TvChannel } from '@/types/api';

function useLogoOf(channel: TvChannel | null): { logo: string; fromGuide: boolean } {
  const fromGuide = useTvStore((s) => (channel ? s.guide?.logos?.[channel.id] : undefined));
  return { logo: channel?.logo || fromGuide || '', fromGuide: !channel?.logo && !!fromGuide };
}

export function TvLogo({ channel, size = 'md' }: { channel: TvChannel; size?: 'sm' | 'md' | 'lg' }) {
  const { logo, fromGuide } = useLogoOf(channel);
  const measured = useLogoTone(logo);
  // The services' guide pictures are mostly white marks on nothing, and their hosts will not let them be measured.
  const tone = measured === 'unknown' && fromGuide ? 'light' : measured;
  return (
    <span className="tv-logo" data-size={size} data-tone={tone}>
      {logo ? <img src={logo} alt="" decoding="async" loading="lazy" draggable={false} /> : <b>{channel.name.slice(0, 2)}</b>}
    </span>
  );
}
