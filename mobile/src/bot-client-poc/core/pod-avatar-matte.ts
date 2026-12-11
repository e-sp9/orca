// Work on a small opaque copy. Keeping one pixel of the original alpha is enough to opt out.
import type { PodPngPixels } from './pod-png'

const WHITE = 0xffffff
type Analysis = ReturnType<typeof survey>

export function podIsOpaque({ rgba }: PodPngPixels): boolean {
  for (let i = 3; i < rgba.length; i += 4) {
    if (rgba[i] !== 255) {
      return false
    }
  }
  return true
}

function rgb(rgba: Uint8Array, i: number): number {
  return (rgba[i]! << 16) | (rgba[i + 1]! << 8) | rgba[i + 2]!
}

function smallCopy(pixels: PodPngPixels): PodPngPixels {
  const step = Math.ceil(Math.max(pixels.width, pixels.height) / 216)
  const width = Math.ceil(pixels.width / step)
  const height = Math.ceil(pixels.height / step)
  const rgba = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let r = 0,
        g = 0,
        b = 0,
        n = 0
      for (let yy = y * step; yy < Math.min(pixels.height, (y + 1) * step); yy++) {
        for (let xx = x * step; xx < Math.min(pixels.width, (x + 1) * step); xx++) {
          const i = 4 * (yy * pixels.width + xx)
          r += pixels.rgba[i]!
          g += pixels.rgba[i + 1]!
          b += pixels.rgba[i + 2]!
          n++
        }
      }
      const i = 4 * (y * width + x)
      rgba[i] = Math.round(r / n)
      rgba[i + 1] = Math.round(g / n)
      rgba[i + 2] = Math.round(b / n)
      rgba[i + 3] = 255
    }
  }
  return { width, height, rgba }
}

function whiteAt(rgba: Uint8Array, i: number): boolean {
  return Math.min(rgba[i]!, rgba[i + 1]!, rgba[i + 2]!) >= 246
}

function whiteRim({ width, height, rgba }: PodPngPixels): boolean {
  let count = 0,
    white = 0
  function visit(x: number, y: number) {
    count++
    if (whiteAt(rgba, (y * width + x) * 4)) {
      white++
    }
  }
  for (let x = 0; x < width; x++) {
    visit(x, 0)
    visit(x, height - 1)
  }
  for (let y = 1; y < height - 1; y++) {
    visit(0, y)
    visit(width - 1, y)
  }
  return white >= count * 0.95
}

function survey({ width, height, rgba }: PodPngPixels) {
  const colors = new Map<number, number>()
  let chromatic = 0,
    dark = 0,
    ink = 0
  let left = width,
    right = -1,
    top = height,
    bottom = -1
  for (let p = 0; p < width * height; p++) {
    const i = p * 4
    if (whiteAt(rgba, i)) {
      continue
    }
    ink++
    const max = Math.max(rgba[i]!, rgba[i + 1]!, rgba[i + 2]!)
    if (max - Math.min(rgba[i]!, rgba[i + 1]!, rgba[i + 2]!) >= 24) {
      chromatic++
    }
    if (max < 90) {
      dark++
    }
    const color = rgb(rgba, i)
    colors.set(color, (colors.get(color) ?? 0) + 1)
    const x = p % width,
      y = Math.floor(p / width)
    left = Math.min(left, x)
    right = Math.max(right, x)
    top = Math.min(top, y)
    bottom = Math.max(bottom, y)
  }
  const palette = [...colors]
    .filter(([, count]) => count >= ink * 0.012)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
  return {
    left,
    right,
    top,
    bottom,
    ink,
    chromatic,
    dark,
    flat: palette.reduce((sum, [, n]) => sum + n, 0),
    palette: new Set(palette.map(([c]) => c))
  }
}

function circle(pixels: PodPngPixels, a: Analysis): boolean {
  const { width, height, rgba } = pixels
  const count = width * height
  const radius = Math.min(width, height) * 0.47
  if (
    a.ink < count * 0.003 ||
    a.ink >= count * 0.08 ||
    a.chromatic >= count * 0.01 ||
    a.flat < a.ink * 0.7 ||
    a.dark < a.ink * 0.72
  ) {
    return false
  }
  const dx = Math.max(Math.abs(a.left - width / 2), Math.abs(a.right - width / 2))
  const dy = Math.max(Math.abs(a.top - height / 2), Math.abs(a.bottom - height / 2))
  if (Math.hypot(dx, dy) > radius * 0.8) {
    return false
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const coverage = radius + 0.5 - Math.hypot(x + 0.5 - width / 2, y + 0.5 - height / 2)
      rgba[(y * width + x) * 4 + 3] = Math.round(255 * Math.max(0, Math.min(1, coverage)))
    }
  }
  return true
}

// Find a solid local colour whose blend with white explains this edge pixel.
function foreground(pixels: PodPngPixels, p: number, palette: Set<number>) {
  const { width, height, rgba } = pixels
  const x = p % width,
    y = Math.floor(p / width),
    i = p * 4
  const r = 255 - rgba[i]!,
    g = 255 - rgba[i + 1]!,
    b = 255 - rgba[i + 2]!
  let best = 24,
    color = WHITE,
    alpha = 0
  for (let yy = Math.max(0, y - 3); yy <= Math.min(height - 1, y + 3); yy++) {
    for (let xx = Math.max(0, x - 3); xx <= Math.min(width - 1, x + 3); xx++) {
      const j = (yy * width + xx) * 4,
        c = rgb(rgba, j)
      if (!palette.has(c)) {
        continue
      }
      const fr = 255 - rgba[j]!,
        fg = 255 - rgba[j + 1]!,
        fb = 255 - rgba[j + 2]!
      const coverage = Math.min(1, (r * fr + g * fg + b * fb) / (fr * fr + fg * fg + fb * fb))
      const error = Math.max(
        Math.abs(r - coverage * fr),
        Math.abs(g - coverage * fg),
        Math.abs(b - coverage * fb)
      )
      const score = error + 0.15 * (Math.abs(xx - x) + Math.abs(yy - y))
      if (score < best) {
        best = score
        color = c
        alpha = Math.round(255 * coverage)
      }
    }
  }
  return { color, alpha }
}

function cutWhite(pixels: PodPngPixels, analysis: Analysis): boolean {
  const { width, height, rgba } = pixels
  const area = width * height
  const visited = new Uint8Array(area)
  const queue = new Int32Array(area)
  const exteriorColors = new Set<number>()
  const holeColors = new Set<number>()
  const edge = new Map<number, ReturnType<typeof foreground>>()
  for (let p = 0; p < area; p++) {
    if (visited[p] || !whiteAt(rgba, p * 4)) {
      continue
    }
    let read = 0,
      written = 1,
      outside = false
    const rimColors = new Set<number>()
    queue[0] = p
    visited[p] = 1
    while (read < written) {
      const point = queue[read++]!,
        x = point % width
      if (x === 0 || x === width - 1 || point < width || point >= area - width) {
        outside = true
      }
      for (let dir = 0; dir < 4; dir++) {
        const n =
          dir === 0 ? point - width : dir === 1 ? point + width : dir === 2 ? point - 1 : point + 1
        if (
          n < 0 ||
          n >= area ||
          (dir === 2 && x === 0) ||
          (dir === 3 && x === width - 1) ||
          visited[n]
        ) {
          continue
        }
        if (whiteAt(rgba, n * 4)) {
          queue[written++] = n
          visited[n] = 1
        } else {
          const f = edge.get(n) ?? foreground(pixels, n, analysis.palette)
          edge.set(n, f)
          rimColors.add(f.color)
        }
      }
    }
    if (outside) {
      rimColors.forEach((color) => exteriorColors.add(color))
    } else {
      rimColors.forEach((color) => holeColors.add(color))
    }
    // Only erase an enclosed opening if its entire rim is one identifiable flat colour.
    if (!outside && (rimColors.size !== 1 || rimColors.has(WHITE))) {
      return false
    }
  }
  for (const color of holeColors) {
    if (!exteriorColors.has(color)) {
      return false
    }
  }
  for (let p = 0; p < area; p++) {
    if (visited[p]) {
      rgba[p * 4 + 3] = 0
    }
  }
  for (const [p, { color, alpha }] of edge) {
    if (color === WHITE || alpha === 255) {
      continue
    }
    const i = p * 4
    rgba[i] = color >> 16
    rgba[i + 1] = color >> 8
    rgba[i + 2] = color
    rgba[i + 3] = alpha
  }
  return true
}

function trim({ width, rgba }: PodPngPixels, a: Analysis): PodPngPixels {
  const w = a.right - a.left + 1,
    h = a.bottom - a.top + 1,
    size = Math.ceil(Math.max(w, h) / 0.86)
  const result = new Uint8Array(size * size * 4)
  const dx = Math.floor((size - w) / 2),
    dy = Math.floor((size - h) / 2)
  for (let y = 0; y < h; y++) {
    const src = ((a.top + y) * width + a.left) * 4
    result.set(rgba.subarray(src, src + w * 4), ((dy + y) * size + dx) * 4)
  }
  return { width: size, height: size, rgba: result }
}

export function cutPodAvatar(source: PodPngPixels): PodPngPixels | null {
  if (!whiteRim(source)) {
    return null
  }
  const pixels = smallCopy(source)
  const a = survey(pixels)
  if (pixels.width === pixels.height && circle(pixels, a)) {
    return pixels
  }
  const area = pixels.width * pixels.height
  if (
    a.chromatic < area * 0.08 ||
    a.chromatic > area * 0.8 ||
    a.flat < a.ink * 0.83 ||
    !cutWhite(pixels, a)
  ) {
    return null
  }
  return trim(pixels, a)
}
