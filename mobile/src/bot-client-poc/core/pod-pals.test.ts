import { describe, expect, it } from 'vitest'
import type { PodBot } from './pod-chat-model'
import { POD_GLYPH_MIN_CONTRAST, podContrastRatio, podGlyphColors } from './pod-glyph-contrast'
import {
  POD_GLYPH_PALETTE,
  POD_PAL_COLORS,
  POD_PAL_LABELS,
  POD_PAL_MOTIFS,
  isPodPalColor,
  isPodPalMotif,
  podAvatarChoicesWith,
  podGlyphAssignments,
  podGlyphFor,
  podPalColorLabel,
  type PodAvatarChoice
} from './pod-pals'

type Listed = Pick<PodBot, 'id' | 'avatarColor' | 'createdAt'>

function bot(id: string, extra: Partial<Listed> = {}): Listed {
  return { id, avatarColor: null, createdAt: null, ...extra }
}

describe('the twelve Pod Pals', () => {
  it('are twelve different motifs, each with a name', () => {
    expect(POD_PAL_MOTIFS).toHaveLength(12)
    expect(new Set(POD_PAL_MOTIFS).size).toBe(12)
    for (const motif of POD_PAL_MOTIFS) {
      expect(POD_PAL_LABELS[motif].length).toBeGreaterThan(0)
      expect(isPodPalMotif(motif)).toBe(true)
    }
    expect(isPodPalMotif('circle')).toBe(false)
    expect(isPodPalMotif(3)).toBe(false)
  })
})

describe('POD_GLYPH_PALETTE', () => {
  it('holds twelve different colours, each with a name', () => {
    expect(POD_GLYPH_PALETTE).toHaveLength(12)
    expect(new Set(POD_GLYPH_PALETTE).size).toBe(12)
    expect(POD_PAL_COLORS.map((each) => each.color)).toEqual([...POD_GLYPH_PALETTE])
    expect(new Set(POD_PAL_COLORS.map((each) => each.label)).size).toBe(12)
    expect(podPalColorLabel('#7c5cfc')).toBe('バイオレット')
    expect(podPalColorLabel('#123456')).toBeNull()
    expect(isPodPalColor('#7C5CFC')).toBe(true)
    expect(isPodPalColor('#123456')).toBe(false)
  })

  it('stands off every surface an avatar sits on, so no palette colour flips to ink', () => {
    // Canvas, sidebar, selected row, floating pill and sheet, in Light and in Dark.
    const surfaces = [
      '#FFFFFF',
      '#F7F7F7',
      '#EAEAEA',
      '#141414',
      '#0F0F10',
      '#2A2A2E',
      '#202022',
      '#1C1C1E'
    ]
    for (const color of POD_GLYPH_PALETTE) {
      expect(color).toMatch(/^#[0-9A-F]{6}$/)
      for (const surface of surfaces) {
        expect(podContrastRatio(color, surface)).toBeGreaterThanOrEqual(POD_GLYPH_MIN_CONTRAST)
        expect(podGlyphColors(color, surface).fill).toBe(color)
      }
      // On the two plain canvases every colour is well clear of the flip.
      expect(podContrastRatio(color, '#FFFFFF')).toBeGreaterThanOrEqual(2)
      expect(podContrastRatio(color, '#141414')).toBeGreaterThanOrEqual(2)
    }
  })

  it('still flips a colour lost in its canvas', () => {
    expect(podGlyphColors('#141414', '#2A2A2E').fill).not.toBe('#141414')
    expect(podGlyphColors('#1C1C1E', '#141414').fill).not.toBe('#1C1C1E')
    expect(podGlyphColors('#F4F4F4', '#EAEAEA').fill).not.toBe('#F4F4F4')
  })
})

describe('podGlyphFor', () => {
  it('gives a bot the same Pod Pal every time', () => {
    expect(podGlyphFor({ id: 'abc', avatarColor: null })).toEqual(
      podGlyphFor({ id: 'abc', avatarColor: null })
    )
    expect(isPodPalMotif(podGlyphFor({ id: 'abc', avatarColor: null }).motif)).toBe(true)
  })

  it("uses the host's hex colour and ignores anything else", () => {
    expect(podGlyphFor({ id: 'abc', avatarColor: '#123456' }).color).toBe('#123456')
    expect(isPodPalColor(podGlyphFor({ id: 'abc', avatarColor: 'blue' }).color)).toBe(true)
  })
})

describe('podGlyphAssignments', () => {
  const twelve = Array.from({ length: 12 }, (_, index) => bot(`bot-${index}`, { createdAt: index }))

  it('gives twelve bots twelve different motifs and twelve different colours', () => {
    const glyphs = podGlyphAssignments(twelve)
    expect(new Set([...glyphs.values()].map((glyph) => glyph.motif)).size).toBe(12)
    expect(new Set([...glyphs.values()].map((glyph) => glyph.color)).size).toBe(12)
  })

  it('never puts the same motif or colour on two bots in a row, however many there are', () => {
    const many = Array.from({ length: 40 }, (_, index) => bot(`b-${index}`, { createdAt: index }))
    const glyphs = podGlyphAssignments(many)
    for (let index = 1; index < many.length; index += 1) {
      const before = glyphs.get(many[index - 1]?.id ?? '')
      const here = glyphs.get(many[index]?.id ?? '')
      expect(here?.motif).not.toBe(before?.motif)
      expect(here?.color).not.toBe(before?.color)
    }
  })

  it('is the same whatever order the host lists the bots in', () => {
    const newestFirst = [...twelve].sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))
    expect(newestFirst[0]?.id).toBe('bot-11')
    expect(podGlyphAssignments(newestFirst)).toEqual(podGlyphAssignments(twelve))
  })

  it("keeps the older bots' Pod Pals when a newer bot arrives", () => {
    const before = podGlyphAssignments(twelve.slice(0, 5))
    const after = podGlyphAssignments([...twelve.slice(0, 5), bot('newcomer', { createdAt: 99 })])
    for (const [id, glyph] of before) {
      expect(after.get(id)).toEqual(glyph)
    }
    const motifs = new Set([...before.values()].map((glyph) => glyph.motif))
    expect(motifs.has(after.get('newcomer')?.motif ?? 'cat')).toBe(false)
  })

  it('keeps a hex colour the host chose', () => {
    expect(podGlyphAssignments([bot('a', { avatarColor: '#123456' })]).get('a')?.color).toBe(
      '#123456'
    )
  })

  it("lays the person's choice over a bot's default, part by part, and moves no other bot", () => {
    const defaults = podGlyphAssignments(twelve)
    const choices = new Map<string, PodAvatarChoice>([
      ['bot-0', { motif: 'penguin' }],
      ['bot-1', { color: '#B9743F' }],
      ['bot-2', { motif: 'robo', color: '#EC4899' }],
      ['gone', { motif: 'star' }]
    ])
    const dressed = podGlyphAssignments(twelve, choices)
    expect(dressed.get('bot-0')).toEqual({ motif: 'penguin', color: defaults.get('bot-0')?.color })
    expect(dressed.get('bot-1')).toEqual({ motif: defaults.get('bot-1')?.motif, color: '#B9743F' })
    expect(dressed.get('bot-2')).toEqual({ motif: 'robo', color: '#EC4899' })
    expect(dressed.has('gone')).toBe(false)
    for (const each of twelve.slice(3)) {
      expect(dressed.get(each.id)).toEqual(defaults.get(each.id))
    }
    // The choice also beats a colour the host set.
    expect(
      podGlyphAssignments([bot('bot-1', { avatarColor: '#123456' })], choices).get('bot-1')?.color
    ).toBe('#B9743F')
  })
})

describe('podAvatarChoicesWith', () => {
  it('sets one part and keeps the other, then goes back to the default on null', () => {
    const motif = podAvatarChoicesWith(new Map(), 'a', { motif: 'fox' })
    expect(motif.get('a')).toEqual({ motif: 'fox' })
    const both = podAvatarChoicesWith(motif, 'a', { color: '#22B573' })
    expect(both.get('a')).toEqual({ motif: 'fox', color: '#22B573' })
    expect(motif.get('a')).toEqual({ motif: 'fox' })
    expect(podAvatarChoicesWith(both, 'a', null).has('a')).toBe(false)
  })

  it('ignores a colour outside the palette', () => {
    expect(podAvatarChoicesWith(new Map(), 'a', { color: '#123456' }).has('a')).toBe(false)
    expect(podAvatarChoicesWith(new Map(), 'a', {}).has('a')).toBe(false)
  })
})
