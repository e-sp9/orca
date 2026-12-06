// One rule for what counts as a time a row was said at, so the time lines, card placement and list
// times read hosts' values the same way.

/** The furthest instant a JavaScript Date can hold (±100,000,000 days from 1970). */
export const POD_MAX_TIME_MS = 8.64e15

/** `at` as a usable epoch-ms time, or null for a missing, non-finite or Date-out-of-range value. */
export function podValidTime(at: number | null | undefined): number | null {
  return typeof at === 'number' && Number.isFinite(at) && Math.abs(at) <= POD_MAX_TIME_MS
    ? at
    : null
}
