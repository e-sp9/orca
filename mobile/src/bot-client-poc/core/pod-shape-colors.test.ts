import { describe, expect, it } from 'vitest'
import { podContrastRatio } from './pod-glyph-contrast'
import { POD_SHAPE_CUT_MIN_CONTRAST, podMixColor, podShapeColors } from './pod-shape-colors'
import { POD_GLYPH_PALETTE } from './pod-shapes'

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

describe('podMixColor', () => {
  it('stirs one colour into another', () => {
    expect(podMixColor('#000000', '#FFFFFF', 0)).toBe('#000000')
    expect(podMixColor('#000000', '#FFFFFF', 1)).toBe('#FFFFFF')
    expect(podMixColor('#000000', '#FFFFFF', 0.5)).toBe('#808080')
  })
})

describe('podShapeColors', () => {
  it('keeps every palette colour as the body, with an inner cut that shows on it', () => {
    for (const color of POD_GLYPH_PALETTE) {
      for (const surface of SURFACES) {
        const { body, cut } = podShapeColors(color, surface)
        expect(body).toBe(color)
        expect(podContrastRatio(cut, body)).toBeGreaterThanOrEqual(POD_SHAPE_CUT_MIN_CONTRAST)
      }
    }
  })

  it('flips a body lost in its canvas, and cuts a pale body a step deeper', () => {
    const black = podShapeColors('#141414', '#141414')
    expect(black.body).not.toBe('#141414')
    expect(podContrastRatio(black.body, '#141414')).toBeGreaterThan(3)
    const pale = podShapeColors('#FFE9A8', '#141414')
    expect(podContrastRatio(pale.cut, '#FFFFFF')).toBeGreaterThan(
      podContrastRatio(pale.body, '#FFFFFF') ?? 0
    )
  })
})
