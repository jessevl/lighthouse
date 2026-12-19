import { describe, expect, it } from 'vitest';
import { FETCH_POLICY_OPTIONS, fetchPolicyLabel, isFetchPolicy, readFetchPolicy } from './fetch-policy';

describe('fetch policies', () => {
  it('offers all three, each saving the API value it names', () => {
    expect(FETCH_POLICY_OPTIONS.map((o) => [o.label, o.value])).toEqual([
      ['Feed only', 'rss_only'],
      ['On open', 'on_demand'],
      ['Always', 'always'],
    ]);
  });

  it('names each policy as Edit feed does', () => {
    expect(fetchPolicyLabel('rss_only')).toBe('Feed only');
    expect(fetchPolicyLabel('on_demand')).toBe('On open');
    expect(fetchPolicyLabel('always')).toBe('Always');
  });

  it('reads a stored value, and anything unknown as Always (the server default)', () => {
    expect(readFetchPolicy('on_demand')).toBe('on_demand');
    expect(readFetchPolicy('rss_only')).toBe('rss_only');
    expect(readFetchPolicy(undefined)).toBe('always');
    expect(readFetchPolicy('sometimes')).toBe('always');
    expect(isFetchPolicy('always')).toBe(true);
    expect(isFetchPolicy(null)).toBe(false);
  });
});
