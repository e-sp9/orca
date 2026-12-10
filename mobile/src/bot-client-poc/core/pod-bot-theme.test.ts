import { describe, expect, it } from 'vitest'
import { POD_GLYPH_PALETTE } from './pod-bot-list'
import {
  POD_BOT_THEME_MIN_CONTRAST,
  POD_BOT_THEME_NEUTRAL,
  POD_BOT_THEME_TEXT,
  podBotThemeColor
} from './pod-bot-theme'
import { podContrastRatio } from './pod-glyph-contrast'

const DARK_CANVAS = '#141414'

function hue(hex: string): number {
  const channel = (at: number) => Number.parseInt(hex.slice(at, at + 2), 16) / 255
  const [r, g, b] = [channel(1), channel(3), channel(5)]
  const max = Math.max(r, g, b)
  const spread = max - Math.min(r, g, b)
  const sector =
    max === r ? ((g - b) / spread + 6) % 6 : max === g ? (b - r) / spread + 2 : (r - g) / spread + 4
  return sector * 60
}

function hueDistance(a: string, b: string): number {
  const apart = Math.abs(hue(a) - hue(b))
  return Math.min(apart, 360 - apart)
}

describe('podBotThemeColor', () => {
  it('gives every palette colour a tone white reads on at AA, in the bot’s own hue', () => {
    for (const color of POD_GLYPH_PALETTE) {
      const tone = podBotThemeColor(color)
      expect(tone).toMatch(/^#[0-9A-F]{6}$/)
      expect(podContrastRatio(POD_BOT_THEME_TEXT, tone)!).toBeGreaterThanOrEqual(
        POD_BOT_THEME_MIN_CONTRAST
      )
      expect(hueDistance(color, tone)).toBeLessThan(4)
      expect(tone).not.toBe(POD_BOT_THEME_NEUTRAL)
    }
  })

  it('stands off the Dark canvas for every palette colour', () => {
    for (const color of POD_GLYPH_PALETTE) {
      expect(podContrastRatio(podBotThemeColor(color), DARK_CANVAS)!).toBeGreaterThanOrEqual(1.6)
    }
  })

  it('keeps AA for host colours at the extremes: neon, pastel, very dark and very bright', () => {
    const extremes = [
      '#FFFF00',
      '#00FF00',
      '#00FFFF',
      '#FF00FF',
      '#FF0000',
      '#0000FF',
      '#FACC15',
      '#A3E635',
      '#FDE68A',
      '#BFDBFE',
      '#FECACA',
      '#0A0A40',
      '#400A0A',
      '#3F6212',
      '#C97A2B',
      '#F59E0B'
    ]
    for (const color of extremes) {
      const tone = podBotThemeColor(color)
      expect(tone).toMatch(/^#[0-9A-F]{6}$/)
      expect(podContrastRatio(POD_BOT_THEME_TEXT, tone)!).toBeGreaterThanOrEqual(
        POD_BOT_THEME_MIN_CONTRAST
      )
    }
  })

  it('walks every hue at full strength without dropping under AA', () => {
    for (let degrees = 0; degrees < 360; degrees += 5) {
      const sector = degrees / 60
      const second = Math.round(255 * (1 - Math.abs((sector % 2) - 1)))
      const [r, g, b] =
        sector < 1
          ? [255, second, 0]
          : sector < 2
            ? [second, 255, 0]
            : sector < 3
              ? [0, 255, second]
              : sector < 4
                ? [0, second, 255]
                : sector < 5
                  ? [second, 0, 255]
                  : [255, 0, second]
      const color = `#${[r, g, b].map((part) => part.toString(16).padStart(2, '0')).join('')}`
      expect(podContrastRatio(POD_BOT_THEME_TEXT, podBotThemeColor(color))!).toBeGreaterThanOrEqual(
        POD_BOT_THEME_MIN_CONTRAST
      )
    }
  })

  it('takes the neutral for black, white and greys, which have no hue to keep', () => {
    for (const color of ['#000000', '#FFFFFF', '#141414', '#52525B', '#EDEDEA', '#808080']) {
      expect(podBotThemeColor(color)).toBe(POD_BOT_THEME_NEUTRAL)
    }
    expect(podContrastRatio(POD_BOT_THEME_TEXT, POD_BOT_THEME_NEUTRAL)!).toBeGreaterThanOrEqual(
      POD_BOT_THEME_MIN_CONTRAST
    )
    expect(podContrastRatio(POD_BOT_THEME_NEUTRAL, DARK_CANVAS)!).toBeGreaterThanOrEqual(1.6)
  })

  it('takes the neutral for anything that is not #RRGGBB', () => {
    for (const color of ['', 'blue', '#12', '#1234', '#GGGGGG', 'rgb(1,2,3)', '#1f7aec80']) {
      expect(podBotThemeColor(color)).toBe(POD_BOT_THEME_NEUTRAL)
    }
    expect(podBotThemeColor(null)).toBe(POD_BOT_THEME_NEUTRAL)
    expect(podBotThemeColor(undefined)).toBe(POD_BOT_THEME_NEUTRAL)
  })

  it('reads a colour whatever its case or padding, and always answers the same', () => {
    expect(podBotThemeColor('#1e88ff')).toBe(podBotThemeColor('#1E88FF'))
    expect(podBotThemeColor(' #1E88FF ')).toBe(podBotThemeColor('#1E88FF'))
  })

  it('calms a vivid colour rather than repeating it', () => {
    // A bright red glyph gives a deeper, less saturated red.
    const tone = podBotThemeColor('#F04452')
    expect(tone).not.toBe('#F04452')
    expect(podContrastRatio(POD_BOT_THEME_TEXT, tone)!).toBeGreaterThan(
      podContrastRatio(POD_BOT_THEME_TEXT, '#F04452')!
    )
  })
})
