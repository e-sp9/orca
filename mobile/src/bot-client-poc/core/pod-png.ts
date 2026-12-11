import { decodeCanonicalBase64Bytes as podBase64Bytes } from '../../transport/encryption/base64-byte-codec'
import { podInflate } from './pod-inflate'

import { pngCrc, PNG_SIGNATURE, PNG_PREFIX } from './pod-png-chunk'

export type PodPngPixels = { width: number; height: number; rgba: Uint8Array }

/** Larger pictures are not read: their colours are not worth the time on the phone's JS thread. */
export const POD_PNG_MAX_PIXELS = 1024 * 1024

export { podBase64Bytes }

function readUint32(bytes: Uint8Array, at: number): number {
  return (
    (((bytes[at] ?? 0) << 24) |
      ((bytes[at + 1] ?? 0) << 16) |
      ((bytes[at + 2] ?? 0) << 8) |
      (bytes[at + 3] ?? 0)) >>>
    0
  )
}

const CHANNELS: Readonly<Record<number, number>> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }

type Header = { width: number; height: number; depth: number; type: number }

const MAX_BYTES = 2 * 1024 * 1024

function headerOf(bytes: Uint8Array): Header | null {
  if (
    bytes.length < 33 ||
    PNG_SIGNATURE.some((v, i) => bytes[i] !== v) ||
    readUint32(bytes, 8) !== 13 ||
    readUint32(bytes, 12) !== 0x49484452 ||
    pngCrc(bytes, 12, 29) !== readUint32(bytes, 29)
  ) {
    return null
  }
  const width = readUint32(bytes, 16)
  const height = readUint32(bytes, 20)
  const depth = bytes[24]!
  const type = bytes[25]!
  const legalDepth = type === 3 ? [1, 2, 4, 8] : type === 0 ? [1, 2, 4, 8, 16] : [8, 16]
  if (
    !width ||
    !height ||
    width > 2048 ||
    height > 2048 ||
    !CHANNELS[type] ||
    !legalDepth.includes(depth) ||
    bytes[26] ||
    bytes[27] ||
    bytes[28]! > 1
  ) {
    return null
  }
  return { width, height, depth, type }
}

export function podPngUriBytes(uri: string): Uint8Array | null {
  const length = uri.length - PNG_PREFIX.length
  if (!uri.startsWith(PNG_PREFIX) || length < 44 || length > Math.ceil(MAX_BYTES / 3) * 4) {
    return null
  }
  const head = podBase64Bytes(uri.slice(PNG_PREFIX.length, PNG_PREFIX.length + 44))
  if (!head || !headerOf(head)) {
    return null
  }
  const bytes = podBase64Bytes(uri.slice(PNG_PREFIX.length))
  return bytes && bytes.length <= MAX_BYTES ? bytes : null
}

function chunks(bytes: Uint8Array) {
  const header = headerOf(bytes)
  if (!header) {
    return null
  }
  let palette: Uint8Array | null = null
  let alpha: Uint8Array | null = null
  const parts: Uint8Array[] = []
  let total = 0
  let ended = false
  let afterData = false
  for (let at = 33; at + 12 <= bytes.length;) {
    const length = readUint32(bytes, at)
    const end = at + 8 + length
    if (end + 4 > bytes.length || pngCrc(bytes, at + 4, end) !== readUint32(bytes, end)) {
      return null
    }
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8))
    const body = bytes.subarray(at + 8, end)
    if (type === 'PLTE') {
      if (palette || parts.length || !length || length % 3 || length > 768) {
        return null
      }
      palette = body
    } else if (type === 'tRNS') {
      const expected =
        header.type === 0
          ? length === 2
          : header.type === 2
            ? length === 6
            : header.type === 3 && palette && length > 0 && length <= palette.length / 3
      if (alpha || parts.length || !expected) {
        return null
      }
      alpha = body
    } else if (type === 'IDAT') {
      if (afterData || (header.type === 3 && !palette)) {
        return null
      }
      parts.push(body)
      total += length
    } else if (type === 'IEND') {
      ended = end + 4 === bytes.length && length === 0
      break
    } else if ((bytes[at + 4]! & 32) === 0) {
      return null
    }
    if (type !== 'IDAT' && parts.length) {
      afterData = true
    }
    at = end + 4
  }
  if (!ended || total < 6) {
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
): Uint8Array | null {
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
        if (!palette || entry * 3 >= palette.length) {
          return null
        }
        rgba[out] = palette[entry * 3] ?? 0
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

// Undefined delegates a valid but unsupported format to the platform decoder. Null rejects it.
export function inspectPodPng(bytes: Uint8Array): PodPngPixels | null | undefined {
  const read = chunks(bytes)
  if (!read) {
    return null
  }
  const { width, height, depth, type } = read.header
  const cmf = read.data[0]!
  const flags = read.data[1]!
  if ((cmf & 15) !== 8 || cmf > 120 || flags & 32 || (cmf * 256 + flags) % 31) {
    return null
  }
  const channels = CHANNELS[type]!
  if (
    bytes[28] ||
    (type === 0 && depth < 8) ||
    (read.alpha && type !== 3) ||
    width * height > POD_PNG_MAX_PIXELS
  ) {
    return undefined
  }
  const pixelBits = channels * depth
  const rowBytes = Math.ceil((width * pixelBits) / 8)
  const raw = new Uint8Array(height * (rowBytes + 1))
  try {
    podInflate(read.data.subarray(0, -4), 2, raw)
    let a = 1
    let b = 0
    for (let start = 0; start < raw.length; start += 5552) {
      const end = Math.min(start + 5552, raw.length)
      for (let i = start; i < end; i++) {
        a += raw[i]!
        b += a
      }
      a %= 65521
      b %= 65521
    }
    if (b * 65536 + a !== readUint32(read.data, read.data.length - 4)) {
      return null
    }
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
  const rgba = toRgba(raw, read.header, rowBytes, read.palette, read.alpha)
  return rgba ? { width, height, rgba } : null
}

export function podPngPixels(bytes: Uint8Array): PodPngPixels | null {
  return inspectPodPng(bytes) ?? null
}
