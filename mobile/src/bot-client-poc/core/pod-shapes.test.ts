import { describe, expect, it } from 'vitest'
import type { PodBot } from './pod-chat-model'
import { POD_GLYPH_MIN_CONTRAST, podContrastRatio, podGlyphColors } from './pod-glyph-contrast'
import {
  POD_GLYPH_COLORS,
  POD_GLYPH_PALETTE,
  POD_SHAPE_LABELS,
  POD_SHAPES,
  isPodPaletteColor,
  isPodShape,
  podAvatarChoicesWith,
  podColorLabel,
  podGlyphAssignments,
  podGlyphFor,
  podHasUpload,
  podHostEmoji,
  podHostLook,
  podLookCaption,
  type PodAvatarChoice,
  type PodPictureColor
} from './pod-shapes'

type Listed = Pick<PodBot, 'id' | 'avatarColor' | 'createdAt' | 'avatar'>

function bot(id: string, extra: Partial<Listed> = {}): Listed {
  return { id, avatarColor: null, createdAt: null, ...extra }
}

const TEAL: PodPictureColor = {
  uri: 'data:image/png;base64,AAAA',
  color: '#0E9F9D',
  tone: 'mid',
  opaque: false
}

describe('the twelve shapes', () => {
  it('are twelve different shapes, each with a name, and none is an animal', () => {
    expect(POD_SHAPES).toHaveLength(12)
    expect(new Set(POD_SHAPES).size).toBe(12)
    for (const shape of POD_SHAPES) {
      expect(POD_SHAPE_LABELS[shape].length).toBeGreaterThan(0)
      expect(isPodShape(shape)).toBe(true)
    }
    for (const animal of ['cat', 'bear', 'bunny', 'bird', 'fox', 'owl', 'penguin', 'robo']) {
      expect(isPodShape(animal)).toBe(false)
    }
    expect(isPodShape(3)).toBe(false)
  })
})

describe('POD_GLYPH_PALETTE', () => {
  it('holds twelve different colours, each with a name', () => {
    expect(POD_GLYPH_PALETTE).toHaveLength(12)
    expect(new Set(POD_GLYPH_PALETTE).size).toBe(12)
    expect(POD_GLYPH_COLORS.map((each) => each.color)).toEqual([...POD_GLYPH_PALETTE])
    expect(new Set(POD_GLYPH_COLORS.map((each) => each.label)).size).toBe(12)
    expect(podColorLabel('#7c5cfc')).toBe('バイオレット')
    expect(podColorLabel('#123456')).toBeNull()
    expect(isPodPaletteColor('#7C5CFC')).toBe(true)
    expect(isPodPaletteColor('#123456')).toBe(false)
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
      expect(podContrastRatio(color, '#FFFFFF')).toBeGreaterThanOrEqual(2)
      expect(podContrastRatio(color, '#141414')).toBeGreaterThanOrEqual(2)
    }
  })
})

describe('the desktop avatar', () => {
  it('reads an upload, an emoji, a mascot and nothing apart', () => {
    expect(podHasUpload({ avatar: 'upload:abc123' })).toBe(true)
    expect(podHasUpload({ avatar: 'upload:' })).toBe(false)
    expect(podHasUpload({ avatar: 'mascot:A1' })).toBe(false)
    expect(podHasUpload({ avatar: null })).toBe(false)
    expect(podHasUpload({})).toBe(false)
    expect(podHostEmoji({ avatar: '📝' })).toBe('📝')
    expect(podHostEmoji({ avatar: '👩🏽‍💻' })).toBe('👩🏽‍💻')
    expect(podHostEmoji({ avatar: 'mascot:A1' })).toBeNull()
    expect(podHostEmoji({ avatar: 'upload:abc' })).toBeNull()
    expect(podHostEmoji({ avatar: 'two words' })).toBeNull()
    expect(podHostEmoji({ avatar: 'x'.repeat(40) })).toBeNull()
    expect(podHostLook({ avatar: 'upload:abc' })).toBe('picture')
    expect(podHostLook({ avatar: '📝' })).toBe('emoji')
    // Orca's own mascots are never drawn here: the bot shows its own shape.
    expect(podHostLook({ avatar: 'mascot:A1' })).toBeNull()
  })
})

describe('podGlyphFor', () => {
  it('gives a bot the same shape every time', () => {
    expect(podGlyphFor({ id: 'abc', avatarColor: null })).toEqual(
      podGlyphFor({ id: 'abc', avatarColor: null })
    )
    expect(isPodShape(podGlyphFor({ id: 'abc', avatarColor: null }).shape)).toBe(true)
  })

  it("uses the host's hex colour and ignores anything else", () => {
    expect(podGlyphFor({ id: 'abc', avatarColor: '#123456' }).color).toBe('#123456')
    expect(isPodPaletteColor(podGlyphFor({ id: 'abc', avatarColor: 'blue' }).color)).toBe(true)
  })

  it('carries a desktop emoji, and draws a mascot as its own shape', () => {
    expect(podGlyphFor({ id: 'abc', avatarColor: null, avatar: '📝' }).emoji).toBe('📝')
    const mascot = podGlyphFor({ id: 'abc', avatarColor: null, avatar: 'mascot:A1' })
    expect(mascot).toEqual(podGlyphFor({ id: 'abc', avatarColor: null }))
  })
})

describe('podGlyphAssignments', () => {
  const twelve = Array.from({ length: 12 }, (_, index) => bot(`bot-${index}`, { createdAt: index }))

  it('gives twelve bots twelve different shapes and twelve different colours', () => {
    const glyphs = podGlyphAssignments(twelve)
    expect(new Set([...glyphs.values()].map((glyph) => glyph.shape)).size).toBe(12)
    expect(new Set([...glyphs.values()].map((glyph) => glyph.color)).size).toBe(12)
  })

  it('never puts the same shape or colour on two bots in a row, however many there are', () => {
    const many = Array.from({ length: 40 }, (_, index) => bot(`b-${index}`, { createdAt: index }))
    const glyphs = podGlyphAssignments(many)
    for (let index = 1; index < many.length; index += 1) {
      const before = glyphs.get(many[index - 1]?.id ?? '')
      const here = glyphs.get(many[index]?.id ?? '')
      expect(here?.shape).not.toBe(before?.shape)
      expect(here?.color).not.toBe(before?.color)
    }
  })

  it('is the same whatever order the host lists the bots in', () => {
    const newestFirst = [...twelve].sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))
    expect(podGlyphAssignments(newestFirst)).toEqual(podGlyphAssignments(twelve))
  })

  it("keeps the older bots' shapes when a newer bot arrives", () => {
    const before = podGlyphAssignments(twelve.slice(0, 5))
    const after = podGlyphAssignments([...twelve.slice(0, 5), bot('newcomer', { createdAt: 99 })])
    for (const [id, glyph] of before) {
      expect(after.get(id)).toEqual(glyph)
    }
    const shapes = new Set([...before.values()].map((glyph) => glyph.shape))
    expect(shapes.has(after.get('newcomer')?.shape ?? 'capsule')).toBe(false)
  })

  it("draws a bot's desktop picture once read and takes its colour where the host set none", () => {
    const listed = [
      bot('pic', { avatar: 'upload:v1', createdAt: 0 }),
      bot('host-colour', { avatar: 'upload:v1', avatarColor: '#DE534E', createdAt: 1 }),
      bot('plain', { createdAt: 2 })
    ]
    const pictures = new Map([
      ['pic', TEAL],
      ['host-colour', TEAL],
      ['plain', TEAL]
    ])
    const glyphs = podGlyphAssignments(listed, undefined, pictures)
    expect(glyphs.get('pic')).toMatchObject({
      color: '#0E9F9D',
      picture: { uri: TEAL.uri, tone: 'mid', opaque: false }
    })
    expect(glyphs.get('host-colour')?.color).toBe('#DE534E')
    // A picture kept for a bot whose desktop no longer has an upload is not drawn.
    expect(glyphs.get('plain')?.picture).toBeUndefined()
  })

  it('moves no other bot when a picture arrives late', () => {
    const listed = twelve.map((each, index) =>
      index === 3 ? { ...each, avatar: 'upload:v1' } : each
    )
    const before = podGlyphAssignments(listed)
    const after = podGlyphAssignments(listed, undefined, new Map([['bot-3', TEAL]]))
    for (const each of listed) {
      if (each.id !== 'bot-3') {
        expect(after.get(each.id)).toEqual(before.get(each.id))
      }
    }
    expect(after.get('bot-3')?.shape).toBe(before.get('bot-3')?.shape)
  })

  it("lays the person's choice over a bot's default, part by part, and moves no other bot", () => {
    const defaults = podGlyphAssignments(twelve)
    const choices = new Map<string, PodAvatarChoice>([
      ['bot-0', { shape: 'orbit' }],
      ['bot-1', { color: '#B9743F' }],
      ['bot-2', { shape: 'prism', color: '#EC4899' }],
      ['gone', { shape: 'spark' }]
    ])
    const picked = podGlyphAssignments(twelve, choices)
    expect(picked.get('bot-0')).toEqual({ shape: 'orbit', color: defaults.get('bot-0')?.color })
    expect(picked.get('bot-1')).toEqual({ shape: defaults.get('bot-1')?.shape, color: '#B9743F' })
    expect(picked.get('bot-2')).toEqual({ shape: 'prism', color: '#EC4899' })
    expect(picked.has('gone')).toBe(false)
    for (const each of twelve.slice(3)) {
      expect(picked.get(each.id)).toEqual(defaults.get(each.id))
    }
    // The choice also beats a colour the host set, and a picture's own colour.
    expect(
      podGlyphAssignments([bot('bot-1', { avatarColor: '#123456' })], choices).get('bot-1')?.color
    ).toBe('#B9743F')
    expect(
      podGlyphAssignments(
        [bot('bot-1', { avatar: 'upload:v1' })],
        choices,
        new Map([['bot-1', TEAL]])
      ).get('bot-1')
    ).toMatchObject({ color: '#B9743F', picture: { uri: TEAL.uri } })
  })
})

describe('podAvatarChoicesWith', () => {
  it('sets one part and keeps the other, then goes back to the default on null', () => {
    const shape = podAvatarChoicesWith(new Map(), 'a', { shape: 'hexagon' })
    expect(shape.get('a')).toEqual({ shape: 'hexagon' })
    const both = podAvatarChoicesWith(shape, 'a', { color: '#22B573' })
    expect(both.get('a')).toEqual({ shape: 'hexagon', color: '#22B573' })
    expect(shape.get('a')).toEqual({ shape: 'hexagon' })
    expect(podAvatarChoicesWith(both, 'a', null).has('a')).toBe(false)
  })

  it('lets the colour follow the picture again with color: null, keeping a picked shape', () => {
    const both = new Map<string, PodAvatarChoice>([['a', { shape: 'dome', color: '#22B573' }]])
    expect(podAvatarChoicesWith(both, 'a', { color: null }).get('a')).toEqual({ shape: 'dome' })
    const colourOnly = new Map<string, PodAvatarChoice>([['a', { color: '#22B573' }]])
    expect(podAvatarChoicesWith(colourOnly, 'a', { color: null }).has('a')).toBe(false)
  })

  it('ignores a colour outside the palette', () => {
    expect(podAvatarChoicesWith(new Map(), 'a', { color: '#123456' }).has('a')).toBe(false)
    expect(podAvatarChoicesWith(new Map(), 'a', {}).has('a')).toBe(false)
  })
})

describe('podLookCaption', () => {
  it('names the shape and colour, or the desktop picture and its theme colour', () => {
    expect(podLookCaption({ shape: 'orbit', color: '#7C5CFC' }, null, undefined)).toBe(
      'オービット · バイオレット'
    )
    expect(podLookCaption({ shape: 'orbit', color: '#123456' }, null, undefined)).toBe('オービット')
    const glyph = { shape: 'orbit' as const, color: '#0E9F9D' }
    expect(podLookCaption({ ...glyph, picture: TEAL }, 'picture', undefined)).toBe(
      'PC のアバター · 自動'
    )
    expect(podLookCaption({ ...glyph, picture: TEAL }, 'picture', { color: '#22B573' })).toBe(
      'PC のアバター · グリーン'
    )
    expect(podLookCaption(glyph, 'emoji', undefined)).toBe('PC の絵文字 · 自動')
  })
})
