/**
 * @file serverInfo.ts
 * @description What the Settings footer and the Account section say about the app and its server: the release's version
 * (VITE_APP_VERSION, set by the release build or read from the repository's VERSION by vite.config; package.json's as a last resort) and the host the app talks to (the configured server URL, else the page's own host).
 */
import pkg from '../../../package.json';
import { getConfiguredServerUrl } from '@/api/base-url';

const builtVersion: unknown = (import.meta.env as Record<string, unknown>).VITE_APP_VERSION;
export const APP_VERSION: string = typeof builtVersion === 'string' && builtVersion && builtVersion !== 'dev' ? builtVersion : pkg.version;

/** "news.home.lan" for https://news.home.lan, or location.host when the app is served by its own API. */
export function serverHost(): string {
  const configured = getConfiguredServerUrl();
  if (configured) {
    try {
      return new URL(configured).host;
    } catch {
      return configured;
    }
  }
  return typeof window !== 'undefined' ? window.location.host : '';
}
