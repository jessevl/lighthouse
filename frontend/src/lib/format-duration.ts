/**
 * @file format-duration.ts
 * @description Reading times as people say them: "12 min", "2 h", "2 h 10 min". Whole minutes in, short text out.
 * Used by: the Books library (time left in the book), the EPUB reader (time left in the chapter and the book).
 */

/** "45 min", "2 h", "2 h 10 min". Zero, negative and non-numeric input read as "0 min"; fractions round up so "left" never undersells. */
export function formatDuration(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return '0 min';
  const total = Math.ceil(minutes);
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  if (hours === 0) return `${rest} min`;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}
