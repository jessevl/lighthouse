/**
 * @file id-hash.ts
 * @description A stable non-negative number from a record id. Ids are strings, but the pictures and hues want a numeric seed; the same id gives the same number on every device. Pure.
 * Used by: edition and picture seeding, the dev gallery.
 */
/** FNV-1a over the id's characters, as an unsigned 32-bit integer. */
export function hashId(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}
