import { describe, expect, it } from 'vitest';
import type { TvChannel } from '@/types/api';
import { playsHls, shelvesOf, zap } from './lineup';

const ch = (id: string, group: TvChannel['group']): TvChannel => ({ id, name: id, group, language: 'eng', logo: '', quality: '', streams: [`https://x.example/${id}.m3u8`] });

describe('the TV lineup', () => {
  const all = [ch('bbc', 'news'), ch('earth', 'nature'), ch('gear', 'travel'), ch('hit', 'knowledge'), ch('wild', 'nature'), ch('f24', 'news')];

  it('shelves nature, history and science, travel and motoring, then news, each in the lineup order', () => {
    const shelves = shelvesOf(all);
    expect(shelves.map((s) => s.label)).toEqual(['Nature', 'History and science', 'Travel and motoring', 'News']);
    expect(shelves[0].channels.map((c) => c.id)).toEqual(['earth', 'wild']);
    expect(shelvesOf([ch('bbc', 'news')]).map((s) => s.label)).toEqual(['News']);
  });

  it('zaps through the lineup in number (shelf) order, wrapping round', () => {
    expect(zap(all, 'bbc', 1)?.id).toBe('f24');
    expect(zap(all, 'f24', 1)?.id).toBe('earth');
    expect(zap(all, 'bbc', -1)?.id).toBe('gear');
    expect(zap(all, null, 1)?.id).toBe('earth');
    expect(zap([], null, 1)).toBeNull();
  });

  it('knows whether the browser plays HLS itself', () => {
    expect(playsHls((t) => (t === 'application/vnd.apple.mpegurl' ? 'maybe' : ''))).toBe(true);
    expect(playsHls(() => '')).toBe(false);
  });
});

describe('toneOf (logo plates)', () => {
  const px = (r: number, g: number, b: number, a: number, n = 20) => Array.from({ length: n }, () => [r, g, b, a]).flat();
  it('reads the opaque pixels only', async () => {
    const { toneOf } = await import('./logoTone');
    expect(toneOf([...px(255, 255, 255, 255), ...px(0, 0, 0, 0, 200)])).toBe('light');
    expect(toneOf([...px(10, 10, 10, 255), ...px(255, 255, 255, 0, 200)])).toBe('dark');
    expect(toneOf(px(255, 255, 255, 0))).toBe('unknown');
    expect(toneOf(px(140, 140, 140, 255))).toBe('unknown');
  });
});

describe('channel numbers', () => {
  it('number the channels in shelf order, slow and cosy before the news', async () => {
    const { numbersOf, byNumber, ordered } = await import('./lineup');
    const all = [ch('bbc', 'news'), ch('fire', 'cosy'), ch('earth', 'nature'), ch('hit', 'knowledge')];
    expect(ordered(all).map((c) => c.id)).toEqual(['earth', 'hit', 'fire', 'bbc']);
    expect(numbersOf(all).get('bbc')).toBe(4);
    expect(byNumber(all, 3)?.id).toBe('fire');
    expect(byNumber(all, 9)).toBeNull();
    expect(zap(all, 'fire', 1)?.id).toBe('bbc');
  });
});

describe('what this browser can play', () => {
  it('leaves out streams in a codec it cannot decode, and channels left with none', async () => {
    const { playableHere } = await import('./lineup');
    const noHevc = (t: string) => (/hvc1|hev1/.test(t) ? '' : 'probably');
    const fire = { ...ch('fire', 'cosy'), streams: ['https://a/1.m3u8'], codecs: ['hvc1.1.4.L120.B0,mp4a.40.2'] };
    const sea = { ...ch('sea', 'cosy'), streams: ['https://a/hevc.m3u8', 'https://a/avc.m3u8'], codecs: ['hvc1.1.4.L120.B0,mp4a.40.2', 'avc1.640029,mp4a.40.2'] };
    const old = { ...ch('earth', 'nature'), codecs: ['mp4a.40.2,avc1.77.30'] };
    const out = playableHere({ checked_at: 0, channels: [fire, sea, old] }, noHevc);
    expect(out.channels.map((c) => c.id)).toEqual(['sea', 'earth']);
    expect(out.channels[0].streams).toEqual(['https://a/avc.m3u8']);
    expect(playableHere({ checked_at: 0, channels: [fire] }, () => 'maybe').channels).toHaveLength(1);
  });
});
