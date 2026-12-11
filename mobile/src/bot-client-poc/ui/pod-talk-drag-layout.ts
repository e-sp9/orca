import type { PodTalkLayout } from '../core/pod-talk-dnd'
import { podMeasure, type PodViewRegistry } from './pod-dnd-measure'
import type { PodView } from './PodOverlay'

/** The shelf a row drops on to pin it when no pin is on screen, relative to the list's top. */
export const POD_SHELF = { inset: 12, top: 8, height: 84 } as const

export type PodTalkLayoutRead = Promise<PodTalkLayout | null>

export type PodTalkViews = {
  viewport: { current: PodView | null }
  stage: { current: PodView | null }
  pillsRow: { current: PodView | null }
  tiles: PodViewRegistry
  rows: PodViewRegistry
  sections: PodViewRegistry
  pills: PodViewRegistry
}

/** The list as it stands now: the stage and its tiles, the sections, the pills, the shelf. */
export async function podReadTalkLayout(
  views: PodTalkViews,
  stageIds: readonly string[],
  wide: boolean,
  scrolled: { y: number; pillsX: number },
  signal: AbortSignal
): Promise<PodTalkLayout | null> {
  const [viewport, stage, pillsRect, tiles, sections, pills, row] = await Promise.all([
    podMeasure(views.viewport.current, signal),
    podMeasure(views.stage.current, signal),
    podMeasure(views.pillsRow.current, signal),
    views.tiles.measureAll(signal, stageIds),
    views.sections.measureAll(signal),
    views.pills.measureAll(signal),
    podMeasure(views.rows.nodes.values().next().value, signal)
  ])
  if (signal.aborted || !viewport) {
    return null
  }
  if (stageIds.length > 0 && (!stage || tiles.size !== stageIds.length)) {
    return null
  }
  const ids = stageIds
  const staged = stage && ids.length > 0
  return {
    scrollY: scrolled.y,
    pillsX: scrolled.pillsX,
    viewport,
    pillsRect,
    pills: [...pills].map(([id, rect]) => ({ id, rect })),
    stage: staged
      ? { rect: stage, ids, heights: ids.map((id) => tiles.get(id)?.height ?? 0) }
      : null,
    shelf: staged
      ? null
      : {
          x: viewport.x + POD_SHELF.inset,
          y: viewport.y + POD_SHELF.top,
          width: viewport.width - 2 * POD_SHELF.inset,
          height: POD_SHELF.height
        },
    sections: [...sections].map(([id, rect]) => ({ id, rect, named: id !== 'all' })),
    rowHeight: row?.height,
    wide
  }
}
