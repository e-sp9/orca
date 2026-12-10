import {
  AGENT_SESSION_MESSAGE_IMAGE_MAX_COUNT,
  AGENT_SESSION_MESSAGE_IMAGE_MAX_TOTAL_BYTES,
  base64DecodedByteLength
} from '../../../../src/shared/agent-session/agent-session-attachments'
import {
  AGENT_IMAGE_MAX_BYTES,
  AGENT_IMAGE_MAX_LONG_EDGE,
  CLIPBOARD_IMAGE_MAX_BASE64_CHARS,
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
import { readRasterImageDimensions } from '../../../../src/shared/file-preview/raster-image-dimensions'
import { decodeBase64Bytes } from '../../transport/encryption/base64-byte-codec'
import type { PodImageDraft } from './pod-chat-model'

export const POD_IMAGE_MAX_COUNT = AGENT_SESSION_MESSAGE_IMAGE_MAX_COUNT
/** The official fitter's JPEG quality. */
export const POD_IMAGE_JPEG_QUALITY = 0.85

const DATA_URL_PREFIX = /^data:image\/[a-z0-9.+-]+;base64,/i
const SIGNATURE_BASE64_CHARS = 16
const CANVAS_QUEUE = new WeakMap<PodImageCanvas, Promise<void>>()
const INVALID_BASE64 = /[^A-Za-z0-9+/]/

export function podIsImageBase64(base64: string): boolean {
  return (
    base64.length > 0 &&
    base64.length % 4 === 0 &&
    !INVALID_BASE64.test(base64.replace(/={1,2}$/, ''))
  )
}

/** Where a picked image is decoded and redrawn. One image is held at a time. */
export type PodImageCanvas = {
  /** Decodes the image and says its size; null when this canvas can't read the format. */
  load: (base64: string, mimeType: string) => Promise<ClipboardImageDimensions | null>
  /** The `source` part of the loaded image drawn at `size` on white, as JPEG base64. */
  draw: (source: LongImageTile, size: ClipboardImageDimensions, quality: number) => Promise<string>
  /** Lets go of the loaded image. */
  release: () => void | Promise<void>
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

type ImageFailure =
  | 'source-bytes'
  | 'pixels'
  | 'tile-width'
  | 'total-bytes'
  | 'format'
  | 'conversion'

class PodImageError extends Error {
  constructor(readonly reason: ImageFailure) {
    super(reason)
  }
}

export function podImageAdmissionError(images: readonly PodImageDraft[]): Error | null {
  if (images.length > POD_IMAGE_MAX_COUNT) {
    return new PodImageCountError()
  }
  return images.reduce((bytes, image) => bytes + base64DecodedByteLength(image.base64), 0) >
    AGENT_SESSION_MESSAGE_IMAGE_MAX_TOTAL_BYTES
    ? new PodImageError('total-bytes')
    : null
}

export function podImageFormat(base64: string): ImageFileSignature | null {
  try {
    return detectImageFileSignature(
      decodeBase64Bytes(base64.replace(DATA_URL_PREFIX, '').slice(0, SIGNATURE_BASE64_CHARS))
    )
  } catch {
    return null
  }
}

function assertPixelBudget({ width, height }: ClipboardImageDimensions): void {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) {
    throw new PodImageError('conversion')
  }
  if (width * height > CLIPBOARD_IMAGE_MAX_PIXELS) {
    throw new PodImageError('pixels')
  }
}

export async function podFitImage(
  picked: { base64: string },
  canvas: PodImageCanvas,
  maxImages: number = POD_IMAGE_MAX_COUNT
): Promise<PodFittedImage[]> {
  if (maxImages < 1) {
    throw new PodImageCountError()
  }
  const base64 = picked.base64.replace(DATA_URL_PREFIX, '')
  if (base64.length > CLIPBOARD_IMAGE_MAX_BASE64_CHARS) {
    throw new PodImageError('source-bytes')
  }
  if (!podIsImageBase64(base64)) {
    throw new PodImageError('conversion')
  }
  const format = podImageFormat(base64)
  if (!format) {
    throw new PodImageError('format')
  }

  // JPEG metadata can put the frame header far past the first block of bytes.
  const prefix = base64.slice(0, 4096)
  const dimensions =
    readRasterImageDimensions(decodeBase64Bytes(prefix)) ??
    (prefix === base64 ? null : readRasterImageDimensions(decodeBase64Bytes(base64)))
  if (!dimensions) {
    throw new PodImageError('conversion')
  }
  assertPixelBudget(dimensions)

  const previous = CANVAS_QUEUE.get(canvas)
  let done!: () => void
  const current = new Promise<void>((resolve) => {
    done = resolve
  })
  CANVAS_QUEUE.set(canvas, current)
  await previous
  try {
    return await fitLoadedImage(base64, format, canvas, maxImages)
  } finally {
    done()
    if (CANVAS_QUEUE.get(canvas) === current) {
      CANVAS_QUEUE.delete(canvas)
    }
  }
}

async function fitLoadedImage(
  base64: string,
  format: ImageFileSignature,
  canvas: PodImageCanvas,
  maxImages: number
): Promise<PodFittedImage[]> {
  try {
    const source = await canvas.load(base64, format.mimeType)
    if (source === null) {
      throw new PodImageError('conversion')
    }
    assertPixelBudget(source)
    const size = clipboardImageSizeWithinEdge(source, AGENT_IMAGE_MAX_LONG_EDGE)
    if (
      size.width === source.width &&
      size.height === source.height &&
      base64DecodedByteLength(base64) <= AGENT_IMAGE_MAX_BYTES
    ) {
      return [{ base64, mimeType: format.mimeType }]
    }

    const tileCount = longImageTileCount(source, AGENT_IMAGE_MAX_LONG_EDGE)
    if (tileCount > 1 && !longImageTileIsLegible(source)) {
      throw new PodImageError('tile-width')
    }
    if (tileCount > maxImages) {
      throw new PodImageCountError()
    }
    const fitted: PodFittedImage[] = []
    for (const tile of longImageTiles(source, AGENT_IMAGE_MAX_LONG_EDGE)) {
      try {
        fitted.push({
          base64: await encodeClipboardImageWithinLimit(
            clipboardImageSizeWithinEdge(tile, AGENT_IMAGE_MAX_LONG_EDGE),
            (target) => {
              if (tileCount > 1 && !longImageTileIsLegible(target)) {
                throw new PodImageError('tile-width')
              }
              return canvas.draw(tile, target, POD_IMAGE_JPEG_QUALITY)
            },
            base64DecodedByteLength,
            AGENT_IMAGE_MAX_BYTES
          ),
          mimeType: 'image/jpeg'
        })
      } catch (error) {
        if (error instanceof Error && error.message === CLIPBOARD_IMAGE_TOO_LARGE_ERROR) {
          throw new PodImageError('conversion')
        }
        throw error
      }
    }
    return fitted
  } finally {
    await canvas.release()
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
  if (failure instanceof PodImageError) {
    switch (failure.reason) {
      case 'pixels':
        return '画像の画素数が上限を超えています。解像度を下げてください'
      case 'tile-width':
        return '縦長画像を分割するには幅が足りません。画像を分けて選んでください'
      case 'total-bytes':
        return '添付画像の合計は 64 MB までです。画像を分けて送信してください'
      case 'format':
        return 'この形式の画像は添付できません（PNG・JPEG・GIF・WebP に対応）'
      case 'conversion':
        return '画像を変換できませんでした。別の画像を選んでください'
      case 'source-bytes':
        break
    }
  }
  if (
    message === CLIPBOARD_IMAGE_TOO_LARGE_ERROR ||
    (failure instanceof PodImageError && failure.reason === 'source-bytes')
  ) {
    const megabytes = Math.floor(CLIPBOARD_IMAGE_MAX_SOURCE_BYTES / (1024 * 1024))
    return `画像は 1 枚 ${megabytes} MB までです`
  }
  if (failure instanceof PodImageCanvasError) {
    return '画像を変換できませんでした。もう一度お試しください'
  }
  return message ? `画像を読み込めませんでした（${message}）` : '画像を読み込めませんでした'
}

/** Why a picture did not reach the host, with the host's own words when it gave any. */
export function podImageUploadFailureText(failure: unknown): string {
  const message = failure instanceof Error ? failure.message.trim() : ''
  return message ? `画像を送信できませんでした（${message}）` : '画像を送信できませんでした'
}
