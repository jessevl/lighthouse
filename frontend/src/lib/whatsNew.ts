/**
 * @file whatsNew.ts
 * @description What's new for this build: Frameer's `createWhatsNew` fed with the release's notes, bundled into the build. The release workflow writes the new features and fixes since the last release (their commit subjects) into the image's build as base64 (`VITE_WHATS_NEW`, with the version in `VITE_APP_VERSION`), so the notes work offline and need no call to GitHub. The parsing, the seen state and their tests are Frameer's (`lib/whatsNew`); a build without notes (a dev build) has none to show.
 * Used by: components/edition/TodayPills, TodayMore.
 */
import { createWhatsNew } from '@frameer/lib/whatsNew';
import { KEYS } from './storage-keys';

const env = (name: string): string => {
  const value: unknown = (import.meta.env as Record<string, unknown>)[name];
  return typeof value === 'string' ? value : '';
};

/** This build's release and whether its notes have been opened on this device (`KEYS.whatsNewSeen`). Read from the build's values when called, so a test can stub them. */
export const bundledWhatsNew = () => createWhatsNew({ seenKey: KEYS.whatsNewSeen, version: env('VITE_APP_VERSION'), notes: env('VITE_WHATS_NEW') });
