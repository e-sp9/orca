import { describe, expect, it } from 'vitest'
import { podBotThemeColor, POD_BOT_THEME_MIN_CONTRAST, POD_BOT_THEME_TEXT } from './pod-bot-theme'
import { podContrastRatio } from './pod-glyph-contrast'
import {
  POD_PAL_ACCENT_MIN_CONTRAST,
  POD_PAL_INK,
  podMixColor,
  podPalColors
} from './pod-pal-colors'
import { POD_GLYPH_PALETTE } from './pod-pals'

// The canvas, the sidebar, a selected row, the floating pill and a sheet, in Light and in Dark.
const SURFACES = [
  '#FFFFFF',
  '#F7F7F7',
  '#EAEAEA',
  '#141414',
  '#0F0F10',
  '#2A2A2E',
  '#202022',
  '#1C1C1E'
]
const ratio = (a: string, b: string) => podContrastRatio(a, b) ?? 0

describe('podMixColor', () => {
  it('stirs one colour into another', () => {
    expect(podMixColor('#000000', '#FFFFFF', 0)).toBe('#000000')
    expect(podMixColor('#000000', '#FFFFFF', 1)).toBe('#FFFFFF')
    expect(podMixColor('#000000', '#FFFFFF', 0.5)).toBe('#808080')
  })
})

describe('podPalColors', () => {
  it('keeps every palette colour as the body and gives it dark eyes that read', () => {
    for (const color of POD_GLYPH_PALETTE) {
      for (const surface of SURFACES) {
        const colors = podPalColors(color, surface)
        expect(colors.body).toBe(color)
        expect(colors.ink).toBe(POD_PAL_INK)
        expect(ratio(colors.ink, colors.body)).toBeGreaterThanOrEqual(3)
        // Eyes on a muzzle, a visor or a face window read better still.
        expect(colors.inkOnLight).toBe(POD_PAL_INK)
        expect(ratio(colors.inkOnLight, colors.light)).toBeGreaterThanOrEqual(7)
        // The light tone is told from the body it sits on.
        expect(ratio(colors.light, colors.body)).toBeGreaterThanOrEqual(1.5)
      }
    }
  })

  it('picks a beak, a crown and leaves that melt into neither the body nor what is around', () => {
    for (const color of POD_GLYPH_PALETTE) {
      for (const surface of SURFACES) {
        const colors = podPalColors(color, surface)
        expect(ratio(colors.beak, colors.body)).toBeGreaterThanOrEqual(POD_PAL_ACCENT_MIN_CONTRAST)
        expect(ratio(colors.gold, colors.body)).toBeGreaterThanOrEqual(POD_PAL_ACCENT_MIN_CONTRAST)
        expect(ratio(colors.gold, surface)).toBeGreaterThanOrEqual(POD_PAL_ACCENT_MIN_CONTRAST)
        expect(ratio(colors.leaf, colors.body)).toBeGreaterThanOrEqual(POD_PAL_ACCENT_MIN_CONTRAST)
        expect(ratio(colors.leaf, surface)).toBeGreaterThanOrEqual(POD_PAL_ACCENT_MIN_CONTRAST)
      }
    }
  })

  it('flips a black bot to light ink on the Dark canvas and keeps its eyes dark', () => {
    const colors = podPalColors('#141414', '#141414')
    expect(colors.body).toBe('#EDEDEA')
    expect(colors.ink).toBe(POD_PAL_INK)
    // A pale body takes a slightly darker tone for its muzzle, not a lighter one.
    expect(ratio(colors.light, colors.body)).toBeGreaterThan(1.1)
  })

  it('gives a body too dark for dark eyes white ones', () => {
    const colors = podPalColors('#141414', '#FFFFFF')
    expect(colors.body).toBe('#141414')
    expect(colors.ink).toBe('#FFFFFF')
    expect(colors.inkOnLight).toBe(POD_PAL_INK)
  })
})

describe('a Pod Pal colour as the chat theme', () => {
  it('gives every palette colour a tone white reads on at WCAG AA', () => {
    for (const color of POD_GLYPH_PALETTE) {
      const tone = podBotThemeColor(color)
      expect(ratio(POD_BOT_THEME_TEXT, tone)).toBeGreaterThanOrEqual(POD_BOT_THEME_MIN_CONTRAST)
    }
    // Twelve colours give twelve tones: a chat still tells its bot by colour.
    expect(new Set(POD_GLYPH_PALETTE.map((color) => podBotThemeColor(color))).size).toBe(12)
  })
})
