import { describe, expect, it } from 'vitest'
import {
  POD_SHIMMER_BRIGHT,
  POD_SHIMMER_DIM,
  POD_SHIMMER_STILL,
  podShimmerRange
} from './pod-shimmer'

describe('podShimmerRange', () => {
  it('rises strictly from 0 to 1 for every letter of a short or long line', () => {
    for (const count of [1, 2, 5, 12, 40]) {
      for (let index = 0; index < count; index += 1) {
        const { inputRange, outputRange } = podShimmerRange(index, count)
        expect(inputRange).toHaveLength(outputRange.length)
        expect(inputRange[0]).toBe(0)
        expect(inputRange.at(-1)).toBe(1)
        for (let step = 1; step < inputRange.length; step += 1) {
          expect(inputRange[step]!).toBeGreaterThan(inputRange[step - 1]!)
        }
      }
    }
  })

  it('brightens each letter once, later letters later: the highlight moves left to right', () => {
    const peaks = Array.from({ length: 5 }, (_, index) => {
      const { inputRange, outputRange } = podShimmerRange(index, 5)
      expect(outputRange.filter((value) => value === POD_SHIMMER_BRIGHT)).toHaveLength(1)
      expect(outputRange[0]).toBe(POD_SHIMMER_DIM)
      expect(outputRange.at(-1)).toBe(POD_SHIMMER_DIM)
      return inputRange[outputRange.indexOf(POD_SHIMMER_BRIGHT)]!
    })
    for (let index = 1; index < peaks.length; index += 1) {
      expect(peaks[index]!).toBeGreaterThan(peaks[index - 1]!)
    }
    // The line rests after the last letter dims.
    expect(podShimmerRange(4, 5).inputRange[3]!).toBeLessThan(0.9)
  })

  it('keeps an out-of-range letter inside the line', () => {
    expect(podShimmerRange(-3, 5)).toEqual(podShimmerRange(0, 5))
    expect(podShimmerRange(99, 5)).toEqual(podShimmerRange(4, 5))
    expect(podShimmerRange(0, 0)).toEqual(podShimmerRange(0, 1))
  })

  it('holds a steady tone between dim and bright when motion is reduced', () => {
    expect(POD_SHIMMER_STILL).toBeGreaterThan(POD_SHIMMER_DIM)
    expect(POD_SHIMMER_STILL).toBeLessThan(POD_SHIMMER_BRIGHT)
  })
})
