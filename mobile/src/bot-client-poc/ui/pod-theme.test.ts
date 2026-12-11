import { describe, expect, it } from 'vitest'
import { podContrastRatio } from '../core/pod-glyph-contrast'
import { POD_DARK, POD_LIGHT, type PodTheme } from './pod-theme'

/** Every opaque surface secondary text (`ink3`) is written on. */
function surfaces(theme: PodTheme): [string, string][] {
  return [
    ['bg', theme.bg],
    ['sidebar', theme.sidebar],
    ['surface', theme.surface],
    ['surfaceSoft', theme.surfaceSoft],
    ['surfaceHover', theme.surfaceHover],
    ['botBubble', theme.botBubble],
    ['card', theme.card],
    ['summaryCard', theme.summaryCard],
    ['choiceKey', theme.choiceKey],
    ['floating', theme.floating],
    ['popover', theme.popover],
    ['group', theme.group]
  ]
}

describe('pod theme', () => {
  it.each([
    ['light', POD_LIGHT],
    ['dark', POD_DARK]
  ])(
    'keeps %s secondary text at 4.5:1 or better on every surface, a selected row included',
    (_, theme) => {
      for (const [name, surface] of surfaces(theme)) {
        const ratio = podContrastRatio(theme.ink3, surface)
        expect(ratio, `${theme.mode} ink3 on ${name}`).not.toBeNull()
        expect(ratio!, `${theme.mode} ink3 on ${name}`).toBeGreaterThanOrEqual(4.5)
      }
    }
  )

  it('keeps light status text and the off switch distinct on their surfaces', () => {
    const theme = POD_LIGHT
    for (const background of [theme.group, theme.surface, theme.surfaceSoft]) {
      expect(podContrastRatio(theme.statusAccent, background)).toBeGreaterThanOrEqual(4.5)
      expect(podContrastRatio(theme.switchOff, background)).toBeGreaterThanOrEqual(3)
    }
    expect(podContrastRatio(theme.switchOff, theme.switchKnob)).toBeGreaterThanOrEqual(3)
  })

  it('keeps a delete readable as words on a sheet and as its confirm button', () => {
    for (const theme of [POD_LIGHT, POD_DARK]) {
      for (const background of [theme.surface, theme.surfaceSoft, theme.popover]) {
        expect(podContrastRatio(theme.danger, background)!).toBeGreaterThanOrEqual(4.5)
      }
      expect(podContrastRatio(theme.onDanger, theme.danger)!).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('keeps the settled pill and the choice key readable on their own fills', () => {
    for (const theme of [POD_LIGHT, POD_DARK]) {
      expect(podContrastRatio(theme.answeredText, theme.answeredBg)!).toBeGreaterThanOrEqual(4.5)
      expect(podContrastRatio(theme.ink2, theme.choiceKey)!).toBeGreaterThanOrEqual(4.5)
      expect(podContrastRatio(theme.ink2, theme.summaryCard)!).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('draws a settled card on the calm greys the design names', () => {
    expect(POD_LIGHT.summaryCard).toBe('#F4F4F5')
    expect(POD_DARK.summaryCard).toBe('#1A1A1C')
    expect(POD_LIGHT.choiceKey).toBe('#F4F4F5')
    expect(POD_DARK.choiceKey).toBe('#242426')
  })

  it('draws the … menu and a profile’s groups on the fills the design names', () => {
    expect(POD_DARK.popover).toBe('#242426')
    expect(POD_LIGHT.popover).toBe('#FFFFFF')
    expect(POD_DARK.group).toBe('#1E1E20')
    expect(POD_LIGHT.group).toBe('#FFFFFF')
  })
})
