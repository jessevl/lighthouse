/**
 * @file device.ts
 * @description This device's identity for handoff: a random id kept under KEYS.deviceId, and a plain name ("your phone")
 * that another device can show. The name is worked out from the user agent, the screen and the e-ink setting; it is not stored,
 * so it follows the setting.
 * Used by: lib/handoff.
 */
import { KEYS } from './storage-keys';
import { useSettingsStore } from '@/stores/settings';

export interface Device {
  id: string;
  name: string;
}

export type DeviceName = 'your phone' | 'your tablet' | 'your e-reader' | 'your computer';

export interface DeviceHints {
  userAgent: string;
  einkMode: boolean;
  /** CSS pixels of the shorter screen side. */
  shortSide: number;
  touch: boolean;
}

/** Pure: the name of a device from what the browser says about it. */
export function deviceNameFor({ userAgent, einkMode, shortSide, touch }: DeviceHints): DeviceName {
  if (einkMode) return 'your e-reader';
  if (/iPad|Tablet/i.test(userAgent) || (/Android/i.test(userAgent) && !/Mobile/i.test(userAgent))) return 'your tablet';
  if (/iPhone|iPod|Android.*Mobile|Mobile.*Android|Windows Phone/i.test(userAgent)) return 'your phone';
  // An iPad asks for the desktop site and says it is a Mac; a touch screen on a Mac is the tell.
  if (touch && /Macintosh/i.test(userAgent)) return 'your tablet';
  if (touch && shortSide > 0 && shortSide < 500) return 'your phone';
  return 'your computer';
}

function randomId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  }
}

function deviceId(): string {
  try {
    const known = localStorage.getItem(KEYS.deviceId);
    if (known) return known;
    const fresh = randomId();
    localStorage.setItem(KEYS.deviceId, fresh);
    return fresh;
  } catch {
    // Storage blocked: an id that lasts the session is still better than none.
    return (memoryId ??= randomId());
  }
}
let memoryId: string | null = null;

export function getDevice(): Device {
  const hasWindow = typeof window !== 'undefined';
  return {
    id: deviceId(),
    name: deviceNameFor({
      userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
      einkMode: useSettingsStore.getState().einkMode,
      shortSide: hasWindow ? Math.min(window.innerWidth, window.innerHeight) : 0,
      touch: typeof navigator !== 'undefined' && (navigator.maxTouchPoints ?? 0) > 0,
    }),
  };
}
