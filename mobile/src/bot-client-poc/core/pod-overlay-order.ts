/** Higher levels sit on top; two layers of one level close newest first. */
export const POD_LAYER = { screen: 0, search: 1, profile: 2, popover: 3, sheet: 4 } as const
export type PodLayerLevel = (typeof POD_LAYER)[keyof typeof POD_LAYER]

/** The layer a press closes: the highest level, the newest within it. */
export function podTopLayer<T extends { level: number }>(all: readonly T[]): T | null {
  let top: T | null = null
  for (const layer of all) {
    if (top === null || layer.level >= top.level) {
      top = layer
    }
  }
  return top
}
