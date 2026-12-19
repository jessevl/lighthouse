/**
 * @file must.ts
 * @description Narrowing for values a spec knows are present (a lookup that must hit, a box of a visible element).
 * It replaces the non-null assertion, which the lint rules forbid, and fails with a message instead of a TypeError.
 *
 * Used by: the e2e specs and fixtures.
 */
export function must<T>(value: T | null | undefined, what = 'value'): T {
  if (value === null || value === undefined) throw new Error(`Expected ${what} to be present`);
  return value;
}
