import { beforeEach, describe, expect, it } from 'vitest';
import { deviceNameFor, getDevice } from './device';

const base = { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120', einkMode: false, shortSide: 900, touch: false };

describe('deviceNameFor', () => {
  it('names a computer, a phone, a tablet and an e-reader', () => {
    expect(deviceNameFor(base)).toBe('your computer');
    expect(deviceNameFor({ ...base, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Mobile/15E148', touch: true, shortSide: 390 })).toBe('your phone');
    expect(deviceNameFor({ ...base, userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) Mobile Safari', touch: true })).toBe('your phone');
    expect(deviceNameFor({ ...base, userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_0)', touch: true })).toBe('your tablet');
    expect(deviceNameFor({ ...base, userAgent: 'Mozilla/5.0 (Linux; Android 13; SM-X700) Safari', touch: true })).toBe('your tablet');
    expect(deviceNameFor({ ...base, userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X)', touch: true })).toBe('your tablet');
  });
  it('e-ink wins over everything', () => {
    expect(deviceNameFor({ ...base, userAgent: 'Mozilla/5.0 (Linux; Android 11; Boox) Mobile', einkMode: true })).toBe('your e-reader');
  });
});

describe('getDevice', () => {
  beforeEach(() => localStorage.clear());
  it('keeps one random id', () => {
    const a = getDevice();
    expect(a.id.length).toBeGreaterThan(8);
    expect(localStorage.getItem('lighthouse-device-id')).toBe(a.id);
    expect(getDevice().id).toBe(a.id);
    expect(a.name).toMatch(/^your /);
  });
});
