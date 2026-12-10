// A picked photo made into what the host's chat takes, by the official phone's own rules
// (`files/attachments/mobile-agent-image-fit.ts`): a small image in a format agents read goes as
// picked, a larger one is redrawn as a JPEG inside the long-edge and byte limits, and a tall
// screenshot is cut into overlapping tiles that stay readable. The official fitter draws on the
// page's own canvas, which a native screen does not have, so the drawing is handed in as
// `PodImageCanvas`; everything decided here is pure and unit-tested.
import {
  AGENT_SESSION_MESSAGE_IMAGE_MAX_COUNT,
  base64DecodedByteLength
} from '../../../../src/shared/agent-session/agent-session-attachments'
import {
  AGENT_IMAGE_MAX_BYTES,
  AGENT_IMAGE_MAX_LONG_EDGE,
  CLIPBOARD_IMAGE_MAX_PIXELS,
  CLIPBOARD_IMAGE_MAX_SOURCE_BYTES,
  CLIPBOARD_IMAGE_TOO_LARGE_ERROR,
  clipboardImageSizeWithinEdge,
  encodeClipboardImageWithinLimit,
  type ClipboardImageDimensions
} from '../../../../src/shared/clipboard/clipboard-image'
import {
  longImageTileCount,
  longImageTileIsLegible,
  longImageTiles,
  type LongImageTile
} from '../../../../src/shared/clipboard/long-image-tiles'
import {
  detectImageFileSignature,
  type ImageFileSignature
} from '../../../../src/shared/file-content/image-file-signature'
import type { PodImageDraft } from './pod-chat-model'

export const POD_IMAGE_MAX_COUNT = AGENT_SESSION_MESSAGE_IMAGE_MAX_COUNT
/** The official fitter's JPEG quality. */
export const POD_IMAGE_JPEG_QUALITY = 0.85

const DATA_URL_PREFIX = /^data:image\/[a-z0-9.+-]+;base64,/i
const SIGNATURE_BASE64_CHARS = 16
const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

/** Where a picked image is decoded and redrawn. One image is held at a time. */
export type PodImageCanvas = {
  /** Decodes the image and says its size; null when this canvas can't read the format. */
  load: (base64: string, mimeType: string) => Promise<ClipboardImageDimensions | null>
  /** The `source` part of the loaded image drawn at `size` on white, as JPEG base64. */
  draw: (source: LongImageTile, size: ClipboardImageDimensions, quality: number) => Promise<string>
  /** Lets go of the loaded image. */
  release: () => void
}

export type PodFittedImage = { base64: string; mimeType: string }

/** More pictures than one message takes. */
export class PodImageCountError extends Error {
  constructor() {
    super(`Up to ${POD_IMAGE_MAX_COUNT} images per message`)
    this.name = 'PodImageCountError'
  }
}

/** The canvas could not be reached or did not answer. */
export class PodImageCanvasError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PodImageCanvasError'
  }
}

/** The first bytes of base64, decoded without a platform decoder. */
function headBytes(base64: string): Uint8Array {
  const head = base64.slice(0, SIGNATURE_BASE64_CHARS).replace(/=+$/, '')
  const bytes: number[] = []
  let bits = 0
  let held = 0
  for (const char of head) {
    const value = BASE64_ALPHABET.indexOf(char)
    if (value === -1) {
      break
    }
    held = (held << 6) | value
    bits += 6
    if (bits >= 8) {
      bits -= 8
      bytes.push((held >> bits) & 0xff)
    }
  }
  return Uint8Array.from(bytes)
}

/** The format the bytes are (PNG, JPEG, GIF or WebP: what agents take inline); null for any other. */
export function podImageFormat(base64: string): ImageFileSignature | null {
  return detectImageFileSignature(headBytes(base64.replace(DATA_URL_PREFIX, '')))
}

/**
 * One picked image as the images to send, in source order: itself when it already fits, one JPEG
 * when it had to shrink, several when it is a tall screenshot. Throws `PodImageCountError` when the
 * tiles outnumber `maxImages`, and the official "too large" error when no readable size fits.
 */
export async function podFitImage(
  picked: { base64: string; mimeType?: string },
  canvas: PodImageCanvas,
  maxImages: number = POD_IMAGE_MAX_COUNT
): Promise<PodFittedImage[]> {
  if (maxImages < 1) {
    throw new PodImageCountError()
  }
  const base64 = picked.base64.replace(DATA_URL_PREFIX, '')
  const signature = podImageFormat(base64)
  try {
    const source = await canvas.load(base64, signature?.mimeType ?? picked.mimeType ?? 'image/png')
    if (source === null) {
      // A format agents read uploads as picked; anything else would reach them unreadable.
      if (signature !== null) {
        return [{ base64, mimeType: signature.mimeType }]
      }
      throw new Error('Failed to decode image')
    }
    const size = clipboardImageSizeWithinEdge(source, AGENT_IMAGE_MAX_LONG_EDGE)
    const unchanged = size.width === source.width && size.height === source.height
    if (
      unchanged &&
      signature !== null &&
      base64DecodedByteLength(base64) <= AGENT_IMAGE_MAX_BYTES
    ) {
      return [{ base64, mimeType: signature.mimeType }]
    }
    const tileCount = longImageTileCount(source, AGENT_IMAGE_MAX_LONG_EDGE)
    if (tileCount === 0) {
      throw new Error(CLIPBOARD_IMAGE_TOO_LARGE_ERROR)
    }
    if (tileCount > 1) {
      if (tileCount > maxImages) {
        throw new PodImageCountError()
      }
      if (!longImageTileIsLegible(source)) {
        throw new Error(CLIPBOARD_IMAGE_TOO_LARGE_ERROR)
      }
    }
    const tiles = longImageTiles(source, AGENT_IMAGE_MAX_LONG_EDGE)
    if (tiles.length === 0) {
      throw new Error(CLIPBOARD_IMAGE_TOO_LARGE_ERROR)
    }
    const fitted: PodFittedImage[] = []
    for (const tile of tiles) {
      const whole = tiles.length === 1
      if (!whole && tile.width * tile.height > CLIPBOARD_IMAGE_MAX_PIXELS) {
        throw new Error(CLIPBOARD_IMAGE_TOO_LARGE_ERROR)
      }
      fitted.push({
        base64: await encodeClipboardImageWithinLimit(
          whole ? size : clipboardImageSizeWithinEdge(tile, AGENT_IMAGE_MAX_LONG_EDGE),
          (target) => {
            // A tile scaled below the width its text needs is no use to the agent.
            if (!whole && !longImageTileIsLegible(target)) {
              throw new Error(CLIPBOARD_IMAGE_TOO_LARGE_ERROR)
            }
            return canvas.draw(tile, target, POD_IMAGE_JPEG_QUALITY)
          },
          base64DecodedByteLength,
          AGENT_IMAGE_MAX_BYTES
        ),
        mimeType: 'image/jpeg'
      })
    }
    return fitted
  } finally {
    canvas.release()
  }
}

/**
 * A fitted image as the composer's draft. The name's extension follows the bytes: the host tells
 * an agent the image's type from its name, so a PNG named `.jpg` would be refused by the model.
 */
export function podImageDraft(
  fitted: PodFittedImage,
  id: string,
  /** The picker's own file, when it still shows what is sent (not for a tile or a redrawn image). */
  localUri?: string
): PodImageDraft {
  const format = podImageFormat(fitted.base64)
  const mimeType = format?.mimeType ?? fitted.mimeType
  return {
    id,
    name: `image.${format?.extension ?? 'png'}`,
    base64: fitted.base64,
    previewUri: localUri ?? `data:${mimeType};base64,${fitted.base64}`
  }
}

/** Why attaching a picture failed, in the reader's words; the raw cause follows when unknown. */
export function podImageFailureText(failure: unknown): string {
  const name = failure instanceof Error ? failure.name : ''
  const message = failure instanceof Error ? failure.message : ''
  if (name === 'ImageLibraryPermissionError') {
    return '写真へのアクセスが許可されていません。端末の設定で許可してください'
  }
  if (name === 'PodImageCountError') {
    return `1 通に添付できる画像は ${POD_IMAGE_MAX_COUNT} 枚までです`
  }
  if (message === CLIPBOARD_IMAGE_TOO_LARGE_ERROR) {
    const megabytes = Math.floor(CLIPBOARD_IMAGE_MAX_SOURCE_BYTES / (1024 * 1024))
    return `画像が大きすぎて添付できません（1 枚 ${megabytes} MB まで）`
  }
  if (name === 'PodImageCanvasError') {
    return '画像を変換できませんでした。もう一度お試しください'
  }
  if (message === 'Failed to decode image') {
    return 'この形式の画像は添付できません（PNG・JPEG・GIF・WebP に対応）'
  }
  return message ? `画像を読み込めませんでした（${message}）` : '画像を読み込めませんでした'
}

/** Why a picture did not reach the host, with the host's own words when it gave any. */
export function podImageUploadFailureText(failure: unknown): string {
  const message = failure instanceof Error ? failure.message.trim() : ''
  return message ? `画像を送信できませんでした（${message}）` : '画像を送信できませんでした'
}
