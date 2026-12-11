import { zlibSync } from 'fflate'
import { encodeBase64Bytes } from '../../transport/encryption/base64-byte-codec'
import type { PodPngPixels } from './pod-png'
import { pngCrc, PNG_PREFIX, PNG_SIGNATURE } from './pod-png-chunk'

export function encodePodPng({ width, height, rgba }: PodPngPixels): string {
  const header = new Uint8Array(13)
  const dimensions = new DataView(header.buffer)
  dimensions.setUint32(0, width)
  dimensions.setUint32(4, height)
  header.set([8, 6], 8)
  const line = width * 4
  const raw = new Uint8Array((line + 1) * height)
  for (let y = 0; y < height; y++) {
    raw.set(rgba.subarray(y * line, (y + 1) * line), y * (line + 1) + 1)
  }
  const compressed = zlibSync(raw, { level: 1 })
  const bytes = new Uint8Array(8 + 36 + header.length + compressed.length)
  bytes.set(PNG_SIGNATURE)
  const view = new DataView(bytes.buffer)
  let offset = 8
  function chunk(type: number, data: Uint8Array) {
    view.setUint32(offset, data.length)
    view.setUint32(offset + 4, type)
    bytes.set(data, offset + 8)
    const end = offset + 8 + data.length
    view.setUint32(end, pngCrc(bytes, offset + 4, end))
    offset = end + 4
  }
  chunk(0x49484452, header)
  chunk(0x49444154, compressed)
  chunk(0x49454e44, new Uint8Array())
  return PNG_PREFIX + encodeBase64Bytes(bytes)
}
