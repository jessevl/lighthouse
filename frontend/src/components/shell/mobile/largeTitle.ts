/**
 * @file largeTitle.ts
 * @description The words under the phone's large title: the subtitle line. How far a scroll has collapsed the title (`collapseProgress`, `COLLAPSE_PX`) is Frameer's.
 * Used by: PhoneShell.
 */

/** "128 unread". A null count leaves the subtitle out; when the feeds were last fetched is the sync dot's to say. */
export function subtitleFor(unread: number | null): string | undefined {
  return unread === null ? undefined : `${unread.toLocaleString('en-GB')} unread`;
}
