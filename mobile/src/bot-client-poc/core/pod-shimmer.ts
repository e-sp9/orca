// The "取り組み中" line's shimmer, as numbers: one highlight crosses the letters from left to right,
// then the line rests before the next pass. Each letter gets the animation ranges that brighten it
// as the highlight passes, so the view needs nothing but React Native's own Animated.

/** One pass and its rest. */
export const POD_SHIMMER_CYCLE_MS = 2200
/** The part of a cycle the highlight spends crossing the line; the rest is a pause. */
const SWEEP = 0.72
/** How many letters wide the highlight's slope is on each side. */
const SPREAD = 2.4

export const POD_SHIMMER_DIM = { light: 0.6, dark: 0.5 }
export const POD_SHIMMER_BRIGHT = 1
/** The whole line's opacity when motion is reduced: steady, between dim and bright. */
export const POD_SHIMMER_STILL = 0.68

export type PodShimmerRange = { inputRange: number[]; outputRange: number[] }

/**
 * The opacity of letter `index` (of `count`) over one cycle from 0 to 1. The input range always
 * rises strictly, as Animated's interpolation needs.
 */
export function podShimmerRange(
  index: number,
  count: number,
  mode: keyof typeof POD_SHIMMER_DIM
): PodShimmerRange {
  const dim = POD_SHIMMER_DIM[mode]
  const letters = Math.max(1, Math.floor(count))
  const at = Math.min(letters - 1, Math.max(0, Math.floor(index)))
  // The highlight's centre runs from one slope before the first letter to one slope past the last.
  const travel = letters - 1 + 2 * SPREAD
  const slope = (SPREAD / travel) * SWEEP
  const peak = ((at + SPREAD) / travel) * SWEEP
  const start = Math.max(0.0005, peak - slope)
  const end = Math.min(0.9995, peak + slope)
  return {
    inputRange: [0, start, peak, end, 1],
    outputRange: [dim, dim, POD_SHIMMER_BRIGHT, dim, dim]
  }
}
