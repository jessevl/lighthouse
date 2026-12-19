/**
 * @file CompassUsage.test.tsx
 * @description Settings › Compass, AI use: the tiles and the per-function bars for the chosen period, the 7 days on a tap, and one line when Compass does not count its use (404) or Lighthouse asked nothing.
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { AiUsage } from '@/types/api';

// A plain answer, not a mock function: Vitest reports a mock's rejected promise as the test's own failure.
let answer: () => Promise<AiUsage> = () => new Promise(() => undefined);
vi.mock('@/api/client', () => ({ api: { getAiUsage: () => answer() } }));

import { CompassUsage } from './CompassUsage';

const usage: AiUsage = {
  app: 'lighthouse',
  windows: {
    '24h': {
      total: { requests: 12, ok: 11, errors: 1, cached: 3, compute_s: 42, latency: { p50_ms: 800, p95_ms: 4200 } },
      functions: { 'text/summary': { requests: 10, compute_s: 30 }, speak: { requests: 2, compute_s: 12 } },
    },
    '7d': { total: { requests: 0 } },
  },
};

describe('CompassUsage', () => {
  it('shows the last 24 hours in tiles and bars, and the 7 days on a tap', async () => {
    answer = () => Promise.resolve(usage);
    render(<CompassUsage />);
    expect((await screen.findByTestId('usage-requests')).textContent).toContain('12');
    expect(screen.getByTestId('usage-functions')).toBeTruthy();
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Period' })).getByRole('radio', { name: '7 days' }));
    expect(screen.getByTestId('compass-usage-empty').textContent).toContain('in the last 7 days');
  });

  it('says so when Compass does not count its use', async () => {
    answer = () => Promise.reject(new Error('API Error 404: This Compass does not count its use'));
    render(<CompassUsage />);
    expect(await screen.findByTestId('compass-usage-none')).toBeTruthy();
    expect(screen.queryByRole('radiogroup', { name: 'Period' })).toBeNull();
  });
});
