// Builds small PNGs for tests: a square of one background with a centred block of another colour,
// encoded by Node's own zlib so the decoder is checked against a reference encoder.
import { deflateSync } from 'node:zlib'

type Rgba = [number, number, number, number]

const CRC_TABLE = Array.from({ length: 256 }, (_, index) => {
  let crc = index
  for (let bit = 0; bit < 8; bit += 1) {
    crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1
  }
  return crc >>> 0
})

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff
  for (const byte of bytes) {
    crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function chunk(type: string, data: Uint8Array): Buffer {
  const out = Buffer.alloc(12 + data.length)
  out.writeUInt32BE(data.length, 0)
  out.write(type, 4, 'latin1')
  Buffer.from(data).copy(out, 8)
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length)
  return out
}

export type TestPng = {
  size?: number
  pixel?: (x: number, y: number) => Rgba
  background: Rgba
  block: Rgba
  /** The block's share of the side (0.5: a centred square half as wide as the picture). */
  blockShare?: number
  /** A second, smaller mark inside the block (dark eyes on a white body, a seam). */
  mark?: Rgba
  /** Each row's filter: all five types are cycled through when 'mixed'. */
  filter?: 'none' | 'mixed'
  interlaced?: boolean
  /** RGB (no alpha channel) instead of RGBA. */
  rgb?: boolean
}

export function testPng(spec: TestPng): Uint8Array {
  const size = spec.size ?? 64
  const share = spec.blockShare ?? 0.5
  const channels = spec.rgb ? 3 : 4
  const rowBytes = size * channels
  const pixels = new Uint8Array(size * rowBytes)
  const from = Math.round((size * (1 - share)) / 2)
  const to = size - from
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const inBlock = x >= from && x < to && y >= from && y < to
      const inMark =
        spec.mark !== undefined && inBlock && Math.abs(y - size / 2) < size * 0.04 && x > from + 2
      const color =
        spec.pixel?.(x, y) ??
        (inMark ? (spec.mark ?? spec.block) : inBlock ? spec.block : spec.background)
      pixels.set(color.slice(0, channels), y * rowBytes + x * channels)
    }
  }
  const raw = new Uint8Array(size * (rowBytes + 1))
  for (let y = 0; y < size; y += 1) {
    const filter = spec.filter === 'mixed' ? y % 5 : 0
    const line = y * (rowBytes + 1)
    raw[line] = filter
    for (let index = 0; index < rowBytes; index += 1) {
      const value = pixels[y * rowBytes + index] ?? 0
      const left = index >= channels ? (pixels[y * rowBytes + index - channels] ?? 0) : 0
      const up = y > 0 ? (pixels[(y - 1) * rowBytes + index] ?? 0) : 0
      const upLeft =
        y > 0 && index >= channels ? (pixels[(y - 1) * rowBytes + index - channels] ?? 0) : 0
      const base = left + up - upLeft
      const paeth =
        Math.abs(base - left) <= Math.abs(base - up) &&
        Math.abs(base - left) <= Math.abs(base - upLeft)
          ? left
          : Math.abs(base - up) <= Math.abs(base - upLeft)
            ? up
            : upLeft
      const predicted = [0, left, up, (left + up) >> 1, paeth][filter] ?? 0
      raw[line + 1 + index] = (value - predicted) & 0xff
    }
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(size, 0)
  header.writeUInt32BE(size, 4)
  header[8] = 8
  header[9] = spec.rgb ? 2 : 6
  header[12] = spec.interlaced ? 1 : 0
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk('IHDR', header),
      chunk('IDAT', deflateSync(raw)),
      chunk('IEND', new Uint8Array())
    ])
  )
}

export function testPngUri(spec: TestPng): string {
  return `data:image/png;base64,${Buffer.from(testPng(spec)).toString('base64')}`
}

export const CLEAR: Rgba = [0, 0, 0, 0]
export const WHITE: Rgba = [255, 255, 255, 255]
export const BLACK: Rgba = [20, 20, 22, 255]
export const TEAL: Rgba = [14, 159, 157, 255]
