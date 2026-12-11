// Reads a PNG's pixels in plain JS, so a desktop picture's colours are worked out the same way on
// the phone (Hermes), in the browser preview and in tests: no canvas, no native module. It reads
// what desktop pictures are (non-interlaced PNG, any colour type) and answers null for anything
// else.
import { podInflate } from './pod-inflate'

export type PodPngPixels = { width: number; height: number; rgba: Uint8Array }

/** Larger pictures are not read: their colours are not worth the time on the phone's JS thread. */
export const POD_PNG_MAX_PIXELS = 1024 * 1024

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const BASE64_VALUE = new Int16Array(128).fill(-1)
for (let index = 0; index < BASE64.length; index += 1) {
  BASE64_VALUE[BASE64.charCodeAt(index)] = index
}

/** Base64 (no line breaks) to bytes; null for anything that isn't base64. */
export function podBase64Bytes(text: string): Uint8Array | null {
  let end = text.length
  while (end > 0 && text.charCodeAt(end - 1) === 61) {
    end -= 1
  }
  const out = new Uint8Array(Math.floor((end * 3) / 4))
  let buffer = 0
  let bits = 0
  let at = 0
  for (let index = 0; index < end; index += 1) {
    const code = text.charCodeAt(index)
    const value = code < 128 ? (BASE64_VALUE[code] ?? -1) : -1
    if (value < 0) {
      return null
    }
    buffer = ((buffer << 6) | value) & 0xffffff
    bits += 6
    if (bits >= 8) {
      bits -= 8
      out[at] = (buffer >> bits) & 0xff
      at += 1
    }
  }
  return out.subarray(0, at)
}

function readUint32(bytes: Uint8Array, at: number): number {
  return (
    (((bytes[at] ?? 0) << 24) |
      ((bytes[at + 1] ?? 0) << 16) |
      ((bytes[at + 2] ?? 0) << 8) |
      (bytes[at + 3] ?? 0)) >>>
    0
  )
}

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10]
const CHANNELS: Readonly<Record<number, number>> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }

type Header = { width: number; height: number; depth: number; type: number }

function chunks(bytes: Uint8Array): {
  header: Header
  palette: Uint8Array | null
  alpha: Uint8Array | null
  data: Uint8Array
} | null {
  if (bytes.length < 33 || SIGNATURE.some((value, index) => bytes[index] !== value)) {
    return null
  }
  let header: Header | null = null
  let palette: Uint8Array | null = null
  let alpha: Uint8Array | null = null
  const parts: Uint8Array[] = []
  let total = 0
  for (let at = 8; at + 8 <= bytes.length;) {
    const length = readUint32(bytes, at)
    const type = String.fromCharCode(
      bytes[at + 4] ?? 0,
      bytes[at + 5] ?? 0,
      bytes[at + 6] ?? 0,
      bytes[at + 7] ?? 0
    )
    const body = bytes.subarray(at + 8, at + 8 + length)
    if (body.length !== length) {
      return null
    }
    if (type === 'IHDR') {
      // Compression, filter method and interlace must all be 0: what desktop pictures are.
      if (length < 13 || body[10] !== 0 || body[11] !== 0 || body[12] !== 0) {
        return null
      }
      header = {
        width: readUint32(body, 0),
        height: readUint32(body, 4),
        depth: body[8] ?? 0,
        type: body[9] ?? 0
      }
    } else if (type === 'PLTE') {
      palette = body
    } else if (type === 'tRNS') {
      alpha = body
    } else if (type === 'IDAT') {
      parts.push(body)
      total += length
    } else if (type === 'IEND') {
      break
    }
    at += 12 + length
  }
  if (!header || total === 0) {
    return null
  }
  const data = new Uint8Array(total)
  let offset = 0
  for (const part of parts) {
    data.set(part, offset)
    offset += part.length
  }
  return { header, palette, alpha, data }
}

function paeth(left: number, up: number, upLeft: number): number {
  const base = left + up - upLeft
  const toLeft = Math.abs(base - left)
  const toUp = Math.abs(base - up)
  const toUpLeft = Math.abs(base - upLeft)
  return toLeft <= toUp && toLeft <= toUpLeft ? left : toUp <= toUpLeft ? up : upLeft
}

/** Undoes one row's filter in place; false for a filter type PNG doesn't have. */
function unfilterRow(
  raw: Uint8Array,
  line: number,
  above: number,
  rowBytes: number,
  pixelBytes: number
): boolean {
  const filter = raw[line - 1] ?? 0
  const end = line + rowBytes
  const hasAbove = above >= 0
  switch (filter) {
    case 0:
      return true
    case 1:
      for (let at = line + pixelBytes; at < end; at += 1) {
        raw[at] = ((raw[at] ?? 0) + (raw[at - pixelBytes] ?? 0)) & 0xff
      }
      return true
    case 2:
      if (hasAbove) {
        for (let index = 0; index < rowBytes; index += 1) {
          raw[line + index] = ((raw[line + index] ?? 0) + (raw[above + index] ?? 0)) & 0xff
        }
      }
      return true
    case 3:
      for (let index = 0; index < rowBytes; index += 1) {
        const left = index >= pixelBytes ? (raw[line + index - pixelBytes] ?? 0) : 0
        const up = hasAbove ? (raw[above + index] ?? 0) : 0
        raw[line + index] = ((raw[line + index] ?? 0) + ((left + up) >> 1)) & 0xff
      }
      return true
    case 4:
      for (let index = 0; index < rowBytes; index += 1) {
        const left = index >= pixelBytes ? (raw[line + index - pixelBytes] ?? 0) : 0
        const up = hasAbove ? (raw[above + index] ?? 0) : 0
        const upLeft = hasAbove && index >= pixelBytes ? (raw[above + index - pixelBytes] ?? 0) : 0
        raw[line + index] = ((raw[line + index] ?? 0) + paeth(left, up, upLeft)) & 0xff
      }
      return true
    default:
      return false
  }
}

function toRgba(
  raw: Uint8Array,
  header: Header,
  rowBytes: number,
  palette: Uint8Array | null,
  alpha: Uint8Array | null
): Uint8Array {
  const { width, height, depth, type } = header
  const channels = CHANNELS[type] ?? 4
  const rgba = new Uint8Array(width * height * 4)
  const sample = depth === 16 ? 2 : 1
  for (let row = 0; row < height; row += 1) {
    const line = row * (rowBytes + 1) + 1
    const first = row * width * 4
    if (type === 6 && depth === 8) {
      rgba.set(raw.subarray(line, line + rowBytes), first)
      continue
    }
    for (let column = 0; column < width; column += 1) {
      const out = first + column * 4
      if (type === 3) {
        const bit = column * depth
        const shift = 8 - depth - (bit & 7)
        const entry = ((raw[line + (bit >> 3)] ?? 0) >> shift) & ((1 << depth) - 1)
        rgba[out] = palette?.[entry * 3] ?? 0
        rgba[out + 1] = palette?.[entry * 3 + 1] ?? 0
        rgba[out + 2] = palette?.[entry * 3 + 2] ?? 0
        rgba[out + 3] = alpha?.[entry] ?? 255
        continue
      }
      // 16-bit samples keep their high byte, which is all a colour reading needs.
      const at = line + column * channels * sample
      const gray = type === 0 || type === 4
      rgba[out] = raw[at] ?? 0
      rgba[out + 1] = raw[at + (gray ? 0 : sample)] ?? 0
      rgba[out + 2] = raw[at + (gray ? 0 : 2 * sample)] ?? 0
      rgba[out + 3] =
        type === 4 ? (raw[at + sample] ?? 0) : type === 6 ? (raw[at + 3 * sample] ?? 0) : 255
    }
  }
  return rgba
}

/** The picture's pixels as RGBA, or null for anything this reader doesn't take. */
export function podPngPixels(bytes: Uint8Array): PodPngPixels | null {
  const read = chunks(bytes)
  if (!read) {
    return null
  }
  const { width, height, depth, type } = read.header
  const channels = CHANNELS[type]
  const depthOk = type === 3 ? [1, 2, 4, 8].includes(depth) : [8, 16].includes(depth)
  if (
    channels === undefined ||
    !depthOk ||
    width === 0 ||
    height === 0 ||
    width * height > POD_PNG_MAX_PIXELS ||
    (type === 3 && !read.palette)
  ) {
    return null
  }
  const pixelBits = channels * depth
  const rowBytes = Math.ceil((width * pixelBits) / 8)
  const raw = new Uint8Array(height * (rowBytes + 1))
  // A zlib stream: deflate, no preset dictionary.
  if (((read.data[0] ?? 0) & 0x0f) !== 8 || ((read.data[1] ?? 0) & 0x20) !== 0) {
    return null
  }
  try {
    podInflate(read.data, 2, raw)
  } catch {
    return null
  }
  const pixelBytes = Math.max(1, pixelBits >> 3)
  for (let row = 0; row < height; row += 1) {
    const line = row * (rowBytes + 1) + 1
    if (!unfilterRow(raw, line, row > 0 ? line - rowBytes - 1 : -1, rowBytes, pixelBytes)) {
      return null
    }
  }
  return { width, height, rgba: toRgba(raw, read.header, rowBytes, read.palette, read.alpha) }
}
