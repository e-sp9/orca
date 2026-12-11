import { describe, expect, it } from 'vitest'
import { demoBotAvatarPng } from '../adapters/mock-pod-chat-demo-avatars'
import { preparePodAvatar } from './pod-avatar-upload'
import { podPngPixels, podPngUriBytes } from './pod-png'
import { pngCrc, PNG_PREFIX } from './pod-png-chunk'
import { TEAL, WHITE, testPng, testPngUri } from './pod-png.test-fixture'

const demo = (id: string) => PNG_PREFIX + demoBotAvatarPng(id)
function decoded(uri: string) {
  const bytes = podPngUriBytes(uri)
  const pixels = bytes && podPngPixels(bytes)
  if (!pixels) {
    throw new Error('Invalid output PNG')
  }
  return pixels
}

describe('desktop upload conversion', () => {
  it('opens the white handle and demattes antialiasing before cropping the mug', () => {
    const source = demo('research')
    const image = preparePodAvatar(source)
    expect(image).toMatchObject({ opaque: false, color: '#9C6236' })
    const { width, height, rgba } = decoded(image!.uri)
    expect(width).toBe(height)
    expect(width).toBeLessThanOrEqual(256)
    const alpha = (x: number, y: number) =>
      rgba[(Math.floor(y * height) * width + Math.floor(x * width)) * 4 + 3]
    expect(alpha(0, 0)).toBe(0)
    expect(alpha(0.5, 0.5)).toBe(255)
    expect(alpha(0.78, 0.5)).toBe(0)
    let partial = 0
    for (let i = 0; i < rgba.length; i += 4) {
      if (rgba[i + 3]! <= 5 || rgba[i + 3]! >= 250) {
        continue
      }
      partial++
      expect(rgba[i]!).toBeLessThanOrEqual(160)
      expect(rgba[i + 2]!).toBeLessThanOrEqual(60)
    }
    expect(partial).toBeGreaterThan(50)
  })
  it('retains the dial mark and masks just the outside of a white circle', () => {
    const image = preparePodAvatar(demo('notes'))
    expect(image).toMatchObject({ color: '#FFFFFF', tone: 'light', opaque: false })
    const { width, rgba } = decoded(image!.uri)
    const px = (x: number, y: number) =>
      Array.from(rgba.subarray(4 * (y * width + x), 4 * (y * width + x) + 4))
    expect(px(1, 1)[3]).toBe(0)
    expect(px(width >> 1, width >> 2)).toEqual(WHITE)
    expect(px(width >> 1, width >> 1)).toEqual([32, 32, 34, 255])
  })
  it('leaves a white-bordered landscape, all-white image and genuine transparency intact', () => {
    for (const [uri, opaque] of [
      [demo('design'), true],
      [demo('ops'), false],
      [testPngUri({ background: WHITE, block: WHITE }), true]
    ] as const) {
      expect(preparePodAvatar(uri)).toMatchObject({ uri, opaque })
    }
  })
  it('keeps a white marking surrounded by an interior accent', () => {
    const uri = testPngUri({
      size: 64,
      background: WHITE,
      block: TEAL,
      pixel(x, y) {
        const radius = Math.max(Math.abs(x - 32), Math.abs(y - 32))
        if (radius <= 4 || radius > 22) {
          return WHITE
        }
        return radius <= 10 ? [50, 40, 70, 255] : TEAL
      }
    })
    expect(preparePodAvatar(uri)).toMatchObject({ uri, opaque: true })
  })
  it('checks file size, dimensions, chunk integrity and completeness; delegates interlacing', () => {
    const original = testPng({ background: WHITE, block: TEAL })
    const uri = (bytes: Uint8Array) => PNG_PREFIX + Buffer.from(bytes).toString('base64')
    for (const bytes of [original.slice(0, -12), original.slice(0, 8)]) {
      expect(preparePodAvatar(uri(bytes))).toBeNull()
    }
    const bad = original.slice()
    bad[45]! ^= 1
    expect(preparePodAvatar(uri(bad))).toBeNull()
    const huge = Buffer.from(original)
    huge.writeUInt32BE(2049, 16)
    huge.writeUInt32BE(pngCrc(huge, 12, 29), 29)
    expect(preparePodAvatar(uri(huge))).toBeNull()
    expect(preparePodAvatar(PNG_PREFIX + 'A'.repeat(2_796_208))).toBeNull()
    const unsupported = testPngUri({ size: 1, background: WHITE, block: TEAL, interlaced: true })
    expect(preparePodAvatar(unsupported)?.uri).toBe(unsupported)
  })
})
