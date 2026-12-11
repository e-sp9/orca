// The pinned stage's grid as numbers: the same rules its styles follow (one bot alone in the
// middle, two sharing a row, then three to a row, every row centred), so a drag can work out where
// each pin would stand with one more bot on the stage, or one fewer, before the stage changes.
import { podSequence, type PodRect } from './pod-dnd'

export const POD_STAGE_PAD_X = 10
export const POD_STAGE_PAD_TOP = 10
export const POD_STAGE_PAD_BOTTOM = 12
export const POD_STAGE_ROW_GAP = 2

/** A column's share of the stage's inner width, and its widest. */
export function podStageColumn(count: number): { share: number; max: number } {
  if (count <= 1) {
    return { share: 0.62, max: 240 }
  }
  return count === 2 ? { share: 0.44, max: 200 } : { share: 1 / 3, max: 190 }
}

/** One bot stands large; more share the width. */
export function podStageGlyphSize(count: number, wide: boolean): number {
  if (count <= 1) {
    return wide ? 84 : 92
  }
  if (count === 2) {
    return wide ? 74 : 80
  }
  if (count === 3) {
    return wide ? 68 : 72
  }
  return wide ? 60 : 66
}

/**
 * Where each tile stands on a stage `width` wide, given each tile's height in order: rows of as
 * many columns as fit, each row centred and as tall as its tallest tile. Relative to the stage.
 */
export function podStageLayout(width: number, heights: readonly number[]): PodRect[] {
  const count = heights.length
  if (count === 0) {
    return []
  }
  const inner = Math.max(0, width - 2 * POD_STAGE_PAD_X)
  const column = podStageColumn(count)
  const columnWidth = Math.min(inner * column.share, column.max)
  const perRow = Math.max(1, Math.min(count, Math.floor((inner + 0.5) / Math.max(1, columnWidth))))
  const rows: number[][] = []
  for (let index = 0; index < count; index += perRow) {
    rows.push(heights.slice(index, index + perRow))
  }
  const rowHeights = rows.map((row) => Math.max(...row))
  const tops = podSequence(rowHeights, POD_STAGE_PAD_TOP, POD_STAGE_ROW_GAP)
  const rects: PodRect[] = []
  rows.forEach((row, rowIndex) => {
    const left = POD_STAGE_PAD_X + (inner - row.length * columnWidth) / 2
    row.forEach((_, column) => {
      rects.push({
        x: left + column * columnWidth,
        y: tops[rowIndex] ?? 0,
        width: columnWidth,
        height: rowHeights[rowIndex] ?? 0
      })
    })
  })
  return rects
}

/**
 * Each tile's height on a stage of `count` tiles, from its height on the stage as it is now
 * (`from` tiles): the glyph grows or shrinks with the count, the label stays.
 */
export function podStageHeightsFor(
  heights: readonly number[],
  from: number,
  count: number,
  wide: boolean
): number[] {
  const change = podStageGlyphSize(count, wide) - podStageGlyphSize(from, wide)
  return heights.map((height) => height + change)
}

/** A height for a tile that isn't on the stage yet: the middle one of the tiles that are. */
export function podStageTypicalHeight(heights: readonly number[], fallback: number): number {
  if (heights.length === 0) {
    return fallback
  }
  const sorted = [...heights].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)] ?? fallback
}
