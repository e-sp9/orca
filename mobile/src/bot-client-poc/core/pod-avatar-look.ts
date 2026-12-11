// What a desktop picture looks like, read once from its pixels: the colour most of its object is
// (its theme colour where the host set none), whether that reads as near-white or near-black, and
// whether the picture fills its square. Desktop pictures come two ways: an object on a
// transparent square, drawn straight onto PodChat's canvas with no frame, or an object on an
// opaque background (white, from most picture makers), drawn as a rounded tile. Either way a
// picture that is near-white in Light (or near-black in Dark) would melt into the canvas, so it
// sits on a soft plate.
import type { PodPictureTone } from './pod-chat-model'
import { podContrastRatio, podLuminance } from './pod-glyph-contrast'
import { podBase64Bytes, podPngPixels, type PodPngPixels } from './pod-png'

export type PodPictureLook = {
  color: string | null
  tone: PodPictureTone
  /** The picture fills its square with an opaque background: it is drawn as a rounded tile. */
  opaque: boolean
}

/** Pixels at least this opaque are the picture's body; soft edges and shadows are not. */
const OPAQUE = 160
/** Bigger pictures are read on a grid of about this many points a side. */
const GRID = 160
/** A border this much one opaque colour is the picture's background. */
const MATTE_SHARE = 0.9
/** How far (per channel) a pixel may be from the background and still be background. */
const MATTE_NEAR = 40
/** With less of the square than this off its background, the picture reads as its background (a
 *  white object on white shows only its few dark marks). */
const OBJECT_SHARE = 0.1
/** Under this contrast against white (or the Dark canvas) a colour reads as near-white (near-black). */
export const POD_PICTURE_TONE_CONTRAST = 1.45
const WHITE = '#FFFFFF'
const DARK_CANVAS = '#141414'
const UNKNOWN: PodPictureLook = { color: null, tone: 'mid', opaque: false }

/** Under a near-white picture on a light canvas: a soft grey the white body stands off. */
export const POD_PICTURE_PLATE_LIGHT = '#E3E6EB'
/** Under a near-black picture on a dark canvas. */
export const POD_PICTURE_PLATE_DARK = '#4A4B52'

type Rgb = [number, number, number]

function hex([red, green, blue]: Rgb): string {
  const part = (value: number) =>
    Math.round(Math.min(255, Math.max(0, value)))
      .toString(16)
      .padStart(2, '0')
  return `#${part(red)}${part(green)}${part(blue)}`.toUpperCase()
}

function toneOf(color: string): PodPictureTone {
  return (podContrastRatio(color, WHITE) ?? 2) < POD_PICTURE_TONE_CONTRAST
    ? 'light'
    : (podContrastRatio(color, DARK_CANVAS) ?? 2) < POD_PICTURE_TONE_CONTRAST
      ? 'dark'
      : 'mid'
}

/** Colours counted in 512 bins; the fullest bin's average is the main colour. */
function createBins() {
  const counts = new Float64Array(512)
  const sums = [new Float64Array(512), new Float64Array(512), new Float64Array(512)]
  return {
    add(rgba: Uint8Array, at: number) {
      const red = rgba[at] ?? 0
      const green = rgba[at + 1] ?? 0
      const blue = rgba[at + 2] ?? 0
      const bin = ((red >> 5) << 6) | ((green >> 5) << 3) | (blue >> 5)
      counts[bin] = (counts[bin] ?? 0) + 1
      ;[red, green, blue].forEach((value, channel) => {
        const sum = sums[channel]
        if (sum) {
          sum[bin] = (sum[bin] ?? 0) + value
        }
      })
    },
    main(): { color: Rgb; count: number } | null {
      let best = -1
      let count = 0
      counts.forEach((each, bin) => {
        if (each > count) {
          best = bin
          count = each
        }
      })
      if (best < 0) {
        return null
      }
      const average = (channel: number) => (sums[channel]?.[best] ?? 0) / count
      return { color: [average(0), average(1), average(2)], count }
    }
  }
}

/** The picture's background: the one opaque colour nearly all its border is, or null. */
function matteOf({ width, height, rgba }: PodPngPixels, step: number): Rgb | null {
  const bins = createBins()
  let border = 0
  const visit = (column: number, row: number) => {
    const at = (row * width + column) * 4
    border += 1
    if ((rgba[at + 3] ?? 0) >= 240) {
      bins.add(rgba, at)
    }
  }
  for (let column = 0; column < width; column += step) {
    visit(column, 0)
    visit(column, height - 1)
  }
  for (let row = step; row < height - 1; row += step) {
    visit(0, row)
    visit(width - 1, row)
  }
  const main = bins.main()
  return main && main.count >= border * MATTE_SHARE ? main.color : null
}

/** The picture's main colour, its tone and whether it fills its square. */
export function podPixelsLook(pixels: PodPngPixels): PodPictureLook {
  const { width, height, rgba } = pixels
  const step = Math.max(1, Math.floor(Math.max(width, height) / GRID))
  const matte = matteOf(pixels, step)
  const bins = createBins()
  let samples = 0
  let object = 0
  for (let row = 0; row < height; row += step) {
    for (let column = 0; column < width; column += step) {
      const at = (row * width + column) * 4
      samples += 1
      if ((rgba[at + 3] ?? 0) < OPAQUE) {
        continue
      }
      const offMatte =
        !matte ||
        Math.max(
          Math.abs((rgba[at] ?? 0) - matte[0]),
          Math.abs((rgba[at + 1] ?? 0) - matte[1]),
          Math.abs((rgba[at + 2] ?? 0) - matte[2])
        ) > MATTE_NEAR
      if (offMatte) {
        object += 1
        bins.add(rgba, at)
      }
    }
  }
  const main = bins.main()
  if (matte && (!main || object < samples * OBJECT_SHARE)) {
    const color = hex(matte)
    return { color, tone: toneOf(color), opaque: true }
  }
  if (!main) {
    return UNKNOWN
  }
  const color = hex(main.color)
  // On its own background the object never melts into the canvas: the tile or the object shows.
  return matte
    ? { color, tone: 'mid', opaque: true }
    : { color, tone: toneOf(color), opaque: false }
}

const PNG_DATA_URI = 'data:image/png;base64,'

/** The look of a `data:image/png;base64,…` picture; anything unreadable is a mid tone, no colour. */
export function podPictureLook(uri: string): PodPictureLook {
  if (!uri.startsWith(PNG_DATA_URI)) {
    return UNKNOWN
  }
  const bytes = podBase64Bytes(uri.slice(PNG_DATA_URI.length))
  const pixels = bytes ? podPngPixels(bytes) : null
  return pixels ? podPixelsLook(pixels) : UNKNOWN
}

/** The plate a picture sits on over `canvas`, or null when it reads well on the canvas itself. */
export function podPicturePlate(tone: PodPictureTone, canvas: string): string | null {
  const luminance = podLuminance(canvas)
  if (luminance === null) {
    return null
  }
  if (tone === 'light' && luminance > 0.45) {
    return POD_PICTURE_PLATE_LIGHT
  }
  if (tone === 'dark' && luminance < 0.2) {
    return POD_PICTURE_PLATE_DARK
  }
  return null
}
