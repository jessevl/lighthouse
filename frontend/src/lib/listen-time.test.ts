import { describe, expect, it } from 'vitest';
import { listenMinutes } from './listen-time';

describe('listenMinutes', () => {
  it('scales reading time by the TTS pace', () => {
    expect(listenMinutes(6)).toBe(10);
    expect(listenMinutes(6, 2)).toBe(5);
  });
  it('is at least one minute', () => {
    expect(listenMinutes(0)).toBe(1);
    expect(listenMinutes(1, 3)).toBe(1);
  });
  it('treats a zero speed as 1', () => {
    expect(listenMinutes(6, 0)).toBe(10);
  });
});
