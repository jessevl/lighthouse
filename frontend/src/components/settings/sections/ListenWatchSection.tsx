/**
 * @file ListenWatchSection.tsx
 * @description Settings › Listen and Watch: the shows and channels in numbers (shows with their episodes, channels with their videos, Up next, and the time Trim silence has saved), then downloads (how many of the first episodes of Up next stay on this device, up to MAX_AUTO_DOWNLOADS, and Wi-Fi only), what happens when Up next ends, the sound (Trim silence, Voice boost), where a new show or channel's items go and calm titles, the SponsorBlock categories skipped in Watch, and live broadcasts. Speed and intro skip are per show, so they are not here. Everything but the numbers is a device setting, saved as it changes.
 * Used by: SettingsPage (Listen and Watch).
 */
/* eslint-disable react-refresh/only-export-components -- the sponsor options are shared with the Settings tests and kept with the page */
import { Group, Row, SegmentedRow, StatTile, StatTiles, StatsGroup, StepperRow, SwitchRow } from '@frameer/settings';
import { savedText } from '@/lib/player/silence';
import { useSoundStore } from '@/lib/player/soundStore';
import { MAX_AUTO_DOWNLOADS, useSettingsStore } from '@/stores/settings';
import type { Arrival } from '@/types/api';
import { count, useServerStats } from './parts';

const ARRIVALS: ReadonlyArray<{ id: Arrival; label: string }> = [
  { id: 'up_next', label: 'Up next' },
  { id: 'new', label: 'New' },
  { id: 'library', label: 'Library' },
];

const AFTER_UP_NEXT: ReadonlyArray<{ id: 'stop' | 'new'; label: string }> = [
  { id: 'stop', label: 'Stop' },
  { id: 'new', label: 'Continue with New' },
];

/** The SponsorBlock categories Lighthouse can skip. */
export const SPONSOR_OPTIONS: ReadonlyArray<{ id: string; label: string; hint: string }> = [
  { id: 'sponsor', label: 'Sponsors', hint: 'Paid promotion inside a video' },
  { id: 'selfpromo', label: 'Self-promotion', hint: 'The creator promoting their own things' },
  { id: 'interaction', label: 'Reminders to subscribe', hint: 'Asks to like, subscribe or follow' },
];

export default function ListenWatchSection() {
  const autoDownloadCount = useSettingsStore((s) => s.autoDownloadCount);
  const setAutoDownloadCount = useSettingsStore((s) => s.setAutoDownloadCount);
  const downloadsWifiOnly = useSettingsStore((s) => s.downloadsWifiOnly);
  const setDownloadsWifiOnly = useSettingsStore((s) => s.setDownloadsWifiOnly);
  const afterUpNext = useSettingsStore((s) => s.afterUpNext);
  const setAfterUpNext = useSettingsStore((s) => s.setAfterUpNext);
  const trimSilence = useSettingsStore((s) => s.trimSilence);
  const setTrimSilence = useSettingsStore((s) => s.setTrimSilence);
  const voiceBoost = useSettingsStore((s) => s.voiceBoost);
  const setVoiceBoost = useSettingsStore((s) => s.setVoiceBoost);
  const saved = useSoundStore((s) => s.total);
  const defaultArrival = useSettingsStore((s) => s.defaultArrival);
  const setDefaultArrival = useSettingsStore((s) => s.setDefaultArrival);
  const calmTitles = useSettingsStore((s) => s.calmTitles);
  const setCalmTitles = useSettingsStore((s) => s.setCalmTitles);
  const liveBroadcasts = useSettingsStore((s) => s.liveBroadcasts);
  const setLiveBroadcasts = useSettingsStore((s) => s.setLiveBroadcasts);
  const sponsorCategories = useSettingsStore((s) => s.sponsorCategories);
  const setSponsorCategories = useSettingsStore((s) => s.setSponsorCategories);
  const library = useServerStats().stats?.library;

  const toggleCategory = (id: string, on: boolean) => setSponsorCategories(on ? [...sponsorCategories, id] : sponsorCategories.filter((c) => c !== id));

  return (
    <>
      {library ? (
        <StatsGroup title="Your shows and channels" testId="listen-stats">
          <StatTiles label="Shows and channels in numbers" columns={4}>
            <StatTile line="podcast" label="Shows" value={library.shows.toLocaleString()} hint={count(library.episodes, 'episode')} testId="stat-shows" />
            <StatTile line="watch" label="Channels" value={library.channels.toLocaleString()} hint={count(library.videos, 'video')} testId="stat-channels" />
            <StatTile line="upnext" label="Up next" value={library.up_next.toLocaleString()} hint="Episodes and stories" />
            <StatTile line="skipforward" label="Silence trimmed" value={saved >= 60 ? savedText(saved) : '–'} hint={trimSilence ? 'Saved so far' : 'Trim silence is off'} />
          </StatTiles>
        </StatsGroup>
      ) : null}

      <Group title="Downloads" foot="Episodes you download yourself stay until played.">
        <StepperRow line="download" label="Download from Up next" hint="The first episodes, kept on this device; 0 turns it off" value={autoDownloadCount} min={0} max={MAX_AUTO_DOWNLOADS} onChange={setAutoDownloadCount} />
        <SwitchRow line="wifioff" label="Wi-Fi only" hint="Downloads wait until you are on Wi-Fi" on={downloadsWifiOnly} onChange={setDownloadsWifiOnly} />
      </Group>

      <Group title="Up next">
        <SegmentedRow<'stop' | 'new'> line="upnext" label="When Up next ends" hint="Or go on with the newest in New" options={AFTER_UP_NEXT} value={afterUpNext} onChange={setAfterUpNext} />
      </Group>

      <Group title="Sound" foot="Each show can choose its own, in its speed menu or its settings.">
        <SwitchRow line="skipforward" label="Trim silence" hint="Quiet stretches play faster, on hosts that allow it" on={trimSilence} onChange={setTrimSilence} />
        <SwitchRow line="volume" label="Voice boost" hint="Evens out loud and quiet voices and lifts them" on={voiceBoost} onChange={setVoiceBoost} />
        <Row line="seekforward" label="Speed and intro skip" hint="Per show, from the speed menu or the show's page" />
      </Group>

      <Group title="New shows and channels" foot="Each show and channel can change it on its own page.">
        <SegmentedRow<Arrival> line="follow" label="New items go to" hint="Up next is Watch later for channels" options={ARRIVALS} value={defaultArrival} onChange={setDefaultArrival} />
        <SwitchRow line="watch" label="Calm titles" hint="Video titles without the shouting" on={calmTitles} onChange={setCalmTitles} />
      </Group>

      <Group title="Skipped in Watch">
        {SPONSOR_OPTIONS.map((o) => (
          <SwitchRow key={o.id} line="skipads" label={o.label} hint={o.hint} on={sponsorCategories.includes(o.id)} onChange={(on) => toggleCategory(o.id, on)} />
        ))}
      </Group>

      <Group title="Extras">
        <SwitchRow line="tv" label="Live broadcasts" hint="Free channels around the clock, under Watch; nothing loads while off" on={liveBroadcasts} onChange={setLiveBroadcasts} />
      </Group>
    </>
  );
}
