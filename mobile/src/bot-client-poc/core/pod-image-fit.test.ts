import { describe, expect, it } from 'vitest'
import { base64DecodedByteLength } from '../../../../src/shared/agent-session/agent-session-attachments'
import {
  AGENT_IMAGE_MAX_BYTES,
  AGENT_IMAGE_MAX_LONG_EDGE,
  CLIPBOARD_IMAGE_MAX_BASE64_CHARS,
  CLIPBOARD_IMAGE_TOO_LARGE_ERROR,
  type ClipboardImageDimensions
} from '../../../../src/shared/clipboard/clipboard-image'
import type { LongImageTile } from '../../../../src/shared/clipboard/long-image-tiles'
import {
  POD_IMAGE_JPEG_QUALITY,
  POD_IMAGE_MAX_COUNT,
  PodImageCanvasError,
  PodImageCountError,
  podFitImage,
  podImageDraft,
  podImageFailureText,
  podImageFormat,
  podImageUploadFailureText,
  type PodImageCanvas
} from './pod-image-fit'

const bytes =
  (...head: number[]) =>
  (size: number) => {
    const all = new Uint8Array(size)
    all.set(head)
    return Buffer.from(all).toString('base64')
  }
function png(size: number, width = 1080, height = 1920): string {
  return bytes(
    137,
    80,
    78,
    71,
    13,
    10,
    26,
    10,
    0,
    0,
    0,
    13,
    73,
    72,
    68,
    82,
    0,
    0,
    width >> 8,
    width & 255,
    0,
    0,
    height >> 8,
    height & 255
  )(size)
}
const jpegHeader = (width: number, height: number) =>
  bytes(0xff, 0xd8, 0xff, 0xc0, 0, 7, 8, height >> 8, height & 255, width >> 8, width & 255)
const jpeg = jpegHeader(4000, 3000)
const tiff = bytes(0x49, 0x49, 0x2a, 0x00)

type Draw = { source: LongImageTile; size: ClipboardImageDimensions; quality: number }

/** A canvas that knows the picture's size and answers each draw with JPEG bytes of a set weight. */
function fakeCanvas(
  source: ClipboardImageDimensions | null,
  drawnBytes: (size: ClipboardImageDimensions) => number = () => 1000
) {
  const draws: Draw[] = []
  const loads: string[] = []
  let released = 0
  const canvas: PodImageCanvas = {
    load: async (_base64, mimeType) => {
      loads.push(mimeType)
      return source
    },
    draw: async (from, size, quality) => {
      draws.push({ source: from, size, quality })
      return jpeg(drawnBytes(size))
    },
    release: () => {
      released += 1
    }
  }
  return { canvas, draws, loads, released: () => released }
}

describe('podImageFormat', () => {
  it('reads the format from the bytes, with or without a data: prefix', () => {
    expect(podImageFormat(png(64))).toEqual({ mimeType: 'image/png', extension: 'png' })
    expect(podImageFormat(jpeg(64))).toEqual({ mimeType: 'image/jpeg', extension: 'jpg' })
    expect(podImageFormat(`data:image/png;base64,${png(64)}`)?.extension).toBe('png')
    expect(podImageFormat(Buffer.from('GIF89a-rest-of-file').toString('base64'))?.extension).toBe(
      'gif'
    )
    expect(podImageFormat(Buffer.from('RIFF0000WEBPVP8 ').toString('base64'))?.extension).toBe(
      'webp'
    )
    expect(podImageFormat(tiff(64))).toBeNull()
    expect(podImageFormat('')).toBeNull()
  })
})

describe('podFitImage', () => {
  it('sends a small image in a format agents read as picked, without redrawing it', async () => {
    const picked = png(5000)
    const fake = fakeCanvas({ width: 1080, height: 1920 })
    expect(await podFitImage({ base64: picked }, fake.canvas)).toEqual([
      { base64: picked, mimeType: 'image/png' }
    ])
    expect(fake.draws).toEqual([])
    expect(fake.loads).toEqual(['image/png'])
    expect(fake.released()).toBe(1)
  })

  it('redraws a photo past the long edge as one JPEG inside it', async () => {
    const fake = fakeCanvas({ width: 4000, height: 3000 })
    const fitted = await podFitImage({ base64: jpeg(9_000_000) }, fake.canvas)
    expect(fitted).toHaveLength(1)
    expect(fitted[0]?.mimeType).toBe('image/jpeg')
    expect(fake.draws).toEqual([
      {
        source: { x: 0, y: 0, width: 4000, height: 3000 },
        size: { width: AGENT_IMAGE_MAX_LONG_EDGE, height: 1500 },
        quality: POD_IMAGE_JPEG_QUALITY
      }
    ])
  })

  it('redraws an image inside the long edge that weighs too much', async () => {
    const fake = fakeCanvas({ width: 1600, height: 1200 })
    const fitted = await podFitImage({ base64: png(AGENT_IMAGE_MAX_BYTES + 3) }, fake.canvas)
    expect(fitted[0]?.mimeType).toBe('image/jpeg')
    expect(fake.draws[0]?.size).toEqual({ width: 1600, height: 1200 })
  })

  it('shrinks again when the JPEG still weighs too much', async () => {
    // Heavy at full size, light once smaller.
    const fake = fakeCanvas({ width: 4000, height: 3000 }, (size) =>
      size.width >= AGENT_IMAGE_MAX_LONG_EDGE ? AGENT_IMAGE_MAX_BYTES * 2 : 1000
    )
    const fitted = await podFitImage({ base64: jpeg(9_000_000) }, fake.canvas)
    expect(fake.draws.length).toBe(2)
    expect(fake.draws[1]!.size.width).toBeLessThan(AGENT_IMAGE_MAX_LONG_EDGE)
    expect(base64DecodedByteLength(fitted[0]!.base64)).toBeLessThanOrEqual(AGENT_IMAGE_MAX_BYTES)
  })

  it('distinguishes compression failure from the input byte limit', async () => {
    const fake = fakeCanvas({ width: 4000, height: 3000 }, () => AGENT_IMAGE_MAX_BYTES * 2)
    await expect(podFitImage({ base64: jpeg(9_000_000) }, fake.canvas)).rejects.toThrow(
      'conversion'
    )
    expect(fake.released()).toBe(1)
  })

  it('cuts a tall screenshot into overlapping tiles in source order', async () => {
    const fake = fakeCanvas({ width: 1080, height: 7000 })
    const fitted = await podFitImage({ base64: png(400_000, 1080, 7000) }, fake.canvas)
    expect(fitted.length).toBeGreaterThan(1)
    expect(fitted.every((each) => each.mimeType === 'image/jpeg')).toBe(true)
    const tops = fake.draws.map((draw) => draw.source.y)
    expect(tops).toEqual(tops.slice().sort((a, b) => a - b))
    expect(fake.draws[0]?.source).toEqual({ x: 0, y: 0, width: 1080, height: 2000 })
    // Neighbours repeat part of the picture, and the last tile ends at its foot.
    expect(fake.draws[1]!.source.y).toBeLessThan(2000)
    const last = fake.draws.at(-1)!.source
    expect(last.y + last.height).toBe(7000)
  })

  it('refuses a screenshot that needs more tiles than the message has room for', async () => {
    const fake = fakeCanvas({ width: 1080, height: 7000 })
    await expect(
      podFitImage({ base64: png(400_000, 1080, 7000) }, fake.canvas, 2)
    ).rejects.toBeInstanceOf(PodImageCountError)
    expect(fake.draws).toEqual([])
    await expect(podFitImage({ base64: png(100) }, fake.canvas, 0)).rejects.toBeInstanceOf(
      PodImageCountError
    )
  })

  it('rejects corrupt input even with a supported header', async () => {
    const fake = fakeCanvas(null)
    await expect(podFitImage({ base64: png(2000) }, fake.canvas)).rejects.toThrow('conversion')
    expect(fake.released()).toBe(1)
  })

  it('rejects unsupported input and JPEGs over either limit before decoding', async () => {
    const fake = fakeCanvas(null)
    for (const [base64, words] of [
      [tiff(2000), 'PNG・JPEG・GIF・WebP'],
      [jpeg((CLIPBOARD_IMAGE_MAX_BASE64_CHARS / 4) * 3 + 3), '1 枚 18 MB'],
      [jpegHeader(8000, 8000)(2000), '画素数']
    ] as const) {
      const failure = await podFitImage({ base64 }, fake.canvas).catch((error: unknown) => error)
      expect(podImageFailureText(failure)).toContain(words)
    }
    expect(fake.loads).toEqual([])
  })

  it('distinguishes a narrow tall image from a large input file', async () => {
    const fake = fakeCanvas({ width: 600, height: 2400 })
    const failure = await podFitImage({ base64: png(2000, 600, 2400) }, fake.canvas).catch(
      (error: unknown) => error
    )
    expect(podImageFailureText(failure)).toContain('幅が足りません')
  })

  it('does not load a second image before the first one has been released', async () => {
    let release!: () => void
    const waiting = new Promise<void>((resolve) => {
      release = resolve
    })
    const fake = fakeCanvas({ width: 1080, height: 1920 })
    fake.canvas.release = () => waiting
    const first = podFitImage({ base64: png(60) }, fake.canvas)
    const second = podFitImage({ base64: png(64) }, fake.canvas)
    await Promise.resolve()
    await Promise.resolve()
    expect(fake.loads).toEqual(['image/png'])
    release()
    await expect(Promise.all([first, second])).resolves.toEqual([
      [{ base64: png(60), mimeType: 'image/png' }],
      [{ base64: png(64), mimeType: 'image/png' }]
    ])
  })

  it('lets go of the picture when the canvas fails', async () => {
    const fake = fakeCanvas({ width: 4000, height: 3000 })
    fake.canvas.draw = async () => {
      throw new PodImageCanvasError('The image canvas did not answer')
    }
    await expect(podFitImage({ base64: jpeg(9_000_000) }, fake.canvas)).rejects.toBeInstanceOf(
      PodImageCanvasError
    )
    expect(fake.released()).toBe(1)
  })
})

describe('podImageDraft', () => {
  it('names the image by its bytes, so the host tells the agent the right type', () => {
    expect(podImageDraft({ base64: png(64), mimeType: 'image/png' }, 'a')).toMatchObject({
      id: 'a',
      name: 'image.png'
    })
    expect(podImageDraft({ base64: jpeg(64), mimeType: 'image/jpeg' }, 'b').name).toBe('image.jpg')
    // The bytes win over what the picker called it.
    expect(podImageDraft({ base64: png(64), mimeType: 'image/jpeg' }, 'c').name).toBe('image.png')
  })

  it('previews from the bytes, or from the picker’s own file when given one', () => {
    const fitted = { base64: jpeg(64), mimeType: 'image/jpeg' }
    expect(podImageDraft(fitted, 'a').previewUri).toBe(`data:image/jpeg;base64,${fitted.base64}`)
    expect(podImageDraft(fitted, 'a', 'file:///cache/picked.jpg').previewUri).toBe(
      'file:///cache/picked.jpg'
    )
    expect(podImageDraft(fitted, 'a').base64).toBe(fitted.base64)
  })
})

describe('what a failed attach says', () => {
  it('names the cause in the reader’s words', () => {
    const denied = new Error('Photo library permission denied')
    denied.name = 'ImageLibraryPermissionError'
    expect(podImageFailureText(denied)).toContain('写真へのアクセス')
    expect(podImageFailureText(new PodImageCountError())).toContain(`${POD_IMAGE_MAX_COUNT} 枚`)
    expect(podImageFailureText(new Error(CLIPBOARD_IMAGE_TOO_LARGE_ERROR))).toContain('18 MB')
    expect(podImageFailureText(new PodImageCanvasError('timeout'))).toContain('変換できません')
  })

  it('keeps an unknown cause readable instead of hiding it', () => {
    expect(podImageFailureText(new Error("Property 'Image' doesn't exist"))).toBe(
      "画像を読み込めませんでした（Property 'Image' doesn't exist）"
    )
    expect(podImageFailureText('?')).toBe('画像を読み込めませんでした')
    expect(podImageUploadFailureText(new Error('Chat attachments are not available'))).toBe(
      '画像を送信できませんでした（Chat attachments are not available）'
    )
    expect(podImageUploadFailureText(null)).toBe('画像を送信できませんでした')
  })
})
