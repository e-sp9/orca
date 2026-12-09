import { describe, expect, it } from 'vitest'
import { POD_DARK, POD_LIGHT } from '../ui/pod-theme'
import { podContrastRatio } from './pod-glyph-contrast'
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
        const { inputRange, outputRange } = podShimmerRange(index, count, 'light')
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
      const { inputRange, outputRange } = podShimmerRange(index, 5, 'light')
      expect(outputRange.filter((value) => value === POD_SHIMMER_BRIGHT)).toHaveLength(1)
      expect(outputRange[0]).toBe(POD_SHIMMER_DIM.light)
      expect(outputRange.at(-1)).toBe(POD_SHIMMER_DIM.light)
      return inputRange[outputRange.indexOf(POD_SHIMMER_BRIGHT)]!
    })
    for (let index = 1; index < peaks.length; index += 1) {
      expect(peaks[index]!).toBeGreaterThan(peaks[index - 1]!)
    }
    // The line rests after the last letter dims.
    expect(podShimmerRange(4, 5, 'light').inputRange[3]!).toBeLessThan(0.9)
  })

  it('keeps an out-of-range letter inside the line', () => {
    expect(podShimmerRange(-3, 5, 'light')).toEqual(podShimmerRange(0, 5, 'light'))
    expect(podShimmerRange(99, 5, 'light')).toEqual(podShimmerRange(4, 5, 'light'))
    expect(podShimmerRange(0, 0, 'light')).toEqual(podShimmerRange(0, 1, 'light'))
  })

  it('holds a steady tone between dim and bright when motion is reduced', () => {
    expect(POD_SHIMMER_STILL).toBeGreaterThan(POD_SHIMMER_DIM.light)
    expect(POD_SHIMMER_STILL).toBeLessThan(POD_SHIMMER_BRIGHT)
  })
})

function composite(ink: string, background: string, opacity: number): string {
  const channel = (hex: string, offset: number) =>
    Number.parseInt(hex.slice(offset, offset + 2), 16)
  return (
    '#' +
    [1, 3, 5]
      .map((offset) =>
        Math.round(channel(ink, offset) * opacity + channel(background, offset) * (1 - opacity))
          .toString(16)
          .padStart(2, '0')
      )
      .join('')
  )
}

it('keeps working text readable at rest, through the sweep, and with reduced motion', () => {
  for (const theme of [POD_LIGHT, POD_DARK]) {
    for (const opacity of [...podShimmerRange(2, 5, theme.mode).outputRange, POD_SHIMMER_STILL]) {
      expect(
        podContrastRatio(composite(theme.ink, theme.bg, opacity), theme.bg)
      ).toBeGreaterThanOrEqual(4.5)
    }
  }
})

it('keeps light secondary text and the pinned star readable on their surfaces', () => {
  for (const surface of [
    POD_LIGHT.bg,
    POD_LIGHT.sidebar,
    POD_LIGHT.surfaceHover,
    POD_LIGHT.floating
  ]) {
    expect(podContrastRatio(POD_LIGHT.ink3, surface)).toBeGreaterThanOrEqual(4.5)
  }
  for (const theme of [POD_LIGHT, POD_DARK]) {
    expect(podContrastRatio(theme.onStar, theme.star)).toBeGreaterThanOrEqual(3)
  }
})
