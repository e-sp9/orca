import { deflateRawSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import {
  POD_PICTURE_PLATE_DARK,
  POD_PICTURE_PLATE_LIGHT,
  podPixelsLook,
  podPicturePlate
} from './pod-avatar-look'
import {
  podBotThemeColor,
  POD_BOT_THEME_MIN_CONTRAST,
  POD_BOT_THEME_NEUTRAL
} from './pod-bot-theme'
import { podContrastRatio } from './pod-glyph-contrast'
import { podInflate } from './pod-inflate'
import { podBase64Bytes, podPngPixels, podPngUriBytes } from './pod-png'
import { BLACK, CLEAR, TEAL, WHITE, testPng, testPngUri } from './pod-png.test-fixture'

const LIGHT_CANVASES = ['#FFFFFF', '#F2F2F2', '#EAEAEA']
const DARK_CANVASES = ['#141414', '#1C1C1E', '#262629']

describe('podBase64Bytes', () => {
  it('reads base64 and refuses anything else', () => {
    expect([...(podBase64Bytes('AQID') ?? [])]).toEqual([1, 2, 3])
    expect([...(podBase64Bytes('AQI=') ?? [])]).toEqual([1, 2])
    expect(podBase64Bytes('AQ!D')).toBeNull()
    expect(podBase64Bytes('ÄQID')).toBeNull()
  })
})

describe('podInflate', () => {
  it('reads stored, fixed and dynamic blocks as zlib wrote them', () => {
    const text = new TextEncoder().encode('PodChat '.repeat(400) + 'のアバター'.repeat(50))
    const noise = Uint8Array.from({ length: 5000 }, (_, index) => (index * 7919) % 251)
    for (const [data, level] of [
      [text, 0],
      [text, 1],
      [text, 9],
      [noise, 6],
      [new Uint8Array([42]), 9]
    ] as const) {
      const out = new Uint8Array(data.length)
      podInflate(new Uint8Array(deflateRawSync(data, { level })), 0, out)
      expect(out).toEqual(data)
    }
  })

  it('refuses a stream that is too short or too long for its picture', () => {
    const data = new Uint8Array(deflateRawSync(new Uint8Array(100).fill(9)))
    expect(() => podInflate(data, 0, new Uint8Array(99))).toThrow()
    expect(() => podInflate(data, 0, new Uint8Array(101))).toThrow()
  })
})

describe('podPngPixels', () => {
  it('reads RGBA and RGB pictures through every row filter', () => {
    for (const rgb of [false, true]) {
      const pixels = podPngPixels(
        testPng({ size: 20, background: CLEAR, block: TEAL, filter: 'mixed', rgb })
      )
      expect(pixels?.width).toBe(20)
      const at = (x: number, y: number) => [
        ...(pixels?.rgba.subarray((y * 20 + x) * 4, (y * 20 + x) * 4 + 4) ?? [])
      ]
      expect(at(10, 10)).toEqual([...TEAL])
      expect(at(0, 0)).toEqual(rgb ? [0, 0, 0, 255] : [0, 0, 0, 0])
    }
  })

  it('answers null for what it does not read', () => {
    expect(podPngPixels(new Uint8Array([1, 2, 3]))).toBeNull()
    expect(podPngPixels(testPng({ background: CLEAR, block: TEAL, interlaced: true }))).toBeNull()
    // Cut off inside its image data.
    const whole = testPng({ background: CLEAR, block: TEAL })
    expect(podPngPixels(whole.subarray(0, -30))).toBeNull()
  })
})

function podPictureLook(uri: string) {
  const bytes = podPngUriBytes(uri)
  const pixels = bytes && podPngPixels(bytes)
  if (!pixels) {
    throw new Error('Expected test PNG')
  }
  return podPixelsLook(pixels)
}

describe('podPictureLook', () => {
  it('reads a coloured object on a transparent square as its colour, mid tone, no plate', () => {
    const look = podPictureLook(testPngUri({ background: CLEAR, block: TEAL }))
    expect(look).toEqual({ color: '#0E9F9D', tone: 'mid', opaque: false })
    for (const canvas of [...LIGHT_CANVASES, ...DARK_CANVASES]) {
      expect(podPicturePlate(look.tone, canvas)).toBeNull()
    }
    // Its colour becomes a theme colour white reads on.
    const tone = podBotThemeColor(look.color)
    expect(tone).not.toBe(POD_BOT_THEME_NEUTRAL)
    expect(podContrastRatio('#FFFFFF', tone)).toBeGreaterThanOrEqual(POD_BOT_THEME_MIN_CONTRAST)
  })

  it('puts a white object with dark marks on a plate in Light only', () => {
    const look = podPictureLook(testPngUri({ background: CLEAR, block: WHITE, mark: BLACK }))
    expect(look).toEqual({ color: '#FFFFFF', tone: 'light', opaque: false })
    for (const canvas of LIGHT_CANVASES) {
      expect(podPicturePlate(look.tone, canvas)).toBe(POD_PICTURE_PLATE_LIGHT)
      expect(podContrastRatio('#FFFFFF', POD_PICTURE_PLATE_LIGHT)).toBeGreaterThan(1.2)
    }
    for (const canvas of DARK_CANVASES) {
      expect(podPicturePlate(look.tone, canvas)).toBeNull()
    }
    // A white picture lends no hue: its chat takes the neutral theme tone.
    expect(podBotThemeColor(look.color)).toBe(POD_BOT_THEME_NEUTRAL)
  })

  it('puts a near-black object on a plate in Dark only', () => {
    const look = podPictureLook(testPngUri({ background: CLEAR, block: BLACK }))
    expect(look.tone).toBe('dark')
    for (const canvas of DARK_CANVASES) {
      expect(podPicturePlate(look.tone, canvas)).toBe(POD_PICTURE_PLATE_DARK)
      expect(podContrastRatio('#141416', POD_PICTURE_PLATE_DARK)).toBeGreaterThan(2)
    }
    for (const canvas of LIGHT_CANVASES) {
      expect(podPicturePlate(look.tone, canvas)).toBeNull()
    }
  })

  it('reads an object on an opaque white square (as most desktop pictures are) by the object', () => {
    const look = podPictureLook(testPngUri({ background: WHITE, block: TEAL, blockShare: 0.45 }))
    expect(look).toEqual({ color: '#0E9F9D', tone: 'mid', opaque: true })
    expect(podPicturePlate(look.tone, '#FFFFFF')).toBeNull()
  })

  it('reads a white object on a white square as white: only its marks would show in Light', () => {
    const look = podPictureLook(
      testPngUri({ background: WHITE, block: WHITE, mark: BLACK, blockShare: 0.5 })
    )
    expect(look).toEqual({ color: '#FFFFFF', tone: 'light', opaque: true })
    expect(podPicturePlate(look.tone, '#FFFFFF')).toBe(POD_PICTURE_PLATE_LIGHT)
    expect(podPicturePlate(look.tone, '#141414')).toBeNull()
  })

  it('answers no colour and a mid tone for anything unreadable', () => {
    const unknown = { color: null, tone: 'mid', opaque: false }
    expect(podPictureLook(testPngUri({ background: CLEAR, block: CLEAR }))).toEqual(unknown)
  })
})
