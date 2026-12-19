/**
 * @file LazyTv.tsx
 * @description The only doors from the app into Live broadcasts, an opt-in extra (Settings › Listen and Watch,
 * `liveBroadcasts`, off by default). Each part is a lazy import, so none of its code (the engine, the guide, the
 * pages, tv.css) is downloaded, parsed or kept in memory until the setting is on, and nothing asks the server for
 * channels until the page is opened. Switched off, the host unmounts and the channel stops (TvHost).
 * Nothing outside components/tv and lib/tv may import them directly; this file is the boundary.
 * Used by: routes/__root (the layer), DesktopShell (the floating window), WatchView (the page).
 */
import { lazy, Suspense } from 'react';
import { useSettingsStore } from '@/stores/settings';

const Host = lazy(() => import('./TvHost').then((m) => ({ default: m.TvHost })));
const Float = lazy(() => import('./TvFloat').then((m) => ({ default: m.TvFloat })));
const Player = lazy(() => import('./TvView').then((m) => ({ default: m.TvView })));
const Guide = lazy(() => import('./TvGuideView').then((m) => ({ default: m.TvGuideView })));

/** The fixed layer that holds the picture, while Live broadcasts is on. */
export function LazyTvHost() {
  const on = useSettingsStore((s) => s.liveBroadcasts);
  return on ? (
    <Suspense fallback={null}>
      <Host />
    </Suspense>
  ) : null;
}

/** The floating window for a channel playing away from its page, while Live broadcasts is on. */
export function LazyTvFloat() {
  const on = useSettingsStore((s) => s.liveBroadcasts);
  return on ? (
    <Suspense fallback={null}>
      <Float />
    </Suspense>
  ) : null;
}

/** The guide page (`tv`) or the player page (`tvplay`); WatchView shows them only while the setting is on. */
export function LazyTvView({ phone, page }: { phone: boolean; page: 'guide' | 'player' }) {
  return <Suspense fallback={null}>{page === 'player' ? <Player phone={phone} /> : <Guide phone={phone} />}</Suspense>;
}
