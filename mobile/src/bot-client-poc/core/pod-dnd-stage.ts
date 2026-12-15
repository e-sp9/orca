import { podSequence, type PodRect } from './pod-dnd'

export const POD_STAGE_PAD_TOP = 36

export function podStageLayout(width: number, heights: readonly number[]): PodRect[] {
  const tops = podSequence(heights, POD_STAGE_PAD_TOP, 0)
  return heights.map((height, index) => ({ x: 0, y: tops[index]!, width, height }))
}

/** A height for a tile that isn't on the stage yet: the middle one of the tiles that are. */
export function podStageTypicalHeight(heights: readonly number[], fallback: number): number {
  if (heights.length === 0) {
    return fallback
  }
  const sorted = [...heights].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)] ?? fallback
}
