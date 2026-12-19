/**
 * @file CompassUsage.tsx
 * @description Settings › Compass, AI use, for admins: what Lighthouse asked of Compass in the last 24 hours or 7 days (a segmented choice right of the heading), as Compass counts it (`GET /v1/ai/usage`, passed on from Compass's `/v1/usage`): requests and how many failed, the typical and slow wait, the compute time and how much came from the cache (statistics tiles), and the compute per function as bars. Counts and timings only. A Compass that does not count its use yet, or none at all, is said in one line.
 * Used by: CompassSection.
 */
import { useEffect, useState } from 'react';
import { Segmented } from '@frameer/components/ui/Segmented';
import { Note, StatBars, StatTile, StatTiles, StatsGroup } from '@frameer/settings';
import { api } from '@/api/client';
import { cachedWords, computeWords, failedWords, msWords, usageBars } from '@/lib/ai-usage';
import type { AiUsage } from '@/types/api';
import { failedStatus } from './parts';

type Range = '24h' | '7d';
type Loaded = { kind: 'usage'; usage: AiUsage } | { kind: 'none' } | { kind: 'failed' } | null;

export function CompassUsage() {
  const [range, setRange] = useState<Range>('24h');
  const [loaded, setLoaded] = useState<Loaded>(null);
  useEffect(() => {
    let live = true;
    api.getAiUsage().then(
      (usage) => live && setLoaded({ kind: 'usage', usage }),
      (error: unknown) => live && setLoaded(failedStatus(error) === 404 ? { kind: 'none' } : { kind: 'failed' }),
    );
    return () => {
      live = false;
    };
  }, []);

  const slice = loaded?.kind === 'usage' ? loaded.usage.windows[range] : undefined;
  const total = slice?.total ?? {};
  const requests = total.requests ?? 0;
  const bars = usageBars(slice);

  return (
    <StatsGroup
      title="AI use"
      testId="compass-usage"
      action={loaded?.kind === 'usage' ? <Segmented<Range> label="Period" options={[{ id: '24h', label: '24 h' }, { id: '7d', label: '7 days' }]} value={range} onChange={setRange} /> : undefined}
      foot="As Compass counts it: counts and timings only, never what was asked."
    >
      {loaded === null ? (
        <Note role="status">Loading…</Note>
      ) : loaded.kind === 'none' ? (
        <Note testId="compass-usage-none">This Compass does not count its use yet.</Note>
      ) : loaded.kind === 'failed' ? (
        <Note role="alert">Compass did not say how much it was used.</Note>
      ) : requests === 0 ? (
        <Note testId="compass-usage-empty">Lighthouse asked nothing of Compass {range === '24h' ? 'in the last 24 hours' : 'in the last 7 days'}.</Note>
      ) : (
        <>
          <StatTiles label="AI use in numbers">
            <StatTile line="send" label="Requests" value={requests.toLocaleString()} hint={failedWords(total)} testId="usage-requests" />
            <StatTile line="timer" label="Typical wait" value={msWords(total.latency?.p50_ms ?? 0)} hint={`Slow ones ${msWords(total.latency?.p95_ms ?? 0)}`} testId="usage-latency" />
            <StatTile line="cpu" label="Compute" value={computeWords(total.compute_s ?? 0)} hint={cachedWords(total)} testId="usage-compute" />
          </StatTiles>
          {bars.length > 0 ? <StatBars label="Compute per function" bars={bars} format={computeWords} testId="usage-functions" /> : null}
        </>
      )}
    </StatsGroup>
  );
}
