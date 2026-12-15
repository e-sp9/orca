import type { PodScrollMetrics } from './pod-chat-scroll'

type PodImageRange = 'visible' | 'near' | null
type Slot = {
  top: number
  height: number
  range: PodImageRange
  preload?: ReturnType<typeof setTimeout>
  notify: (active: boolean) => void
  measure: () => void
}

export function createPodImageViewport() {
  const slots = new Set<Slot>()
  let header = 0
  let dock = 0
  let metrics: PodScrollMetrics = { offsetY: 0, viewportHeight: 0, contentHeight: 0 }

  function update(slot: Slot) {
    const { viewportHeight: height, offsetY, contentHeight } = metrics
    if (!height || !contentHeight || !slot.height) {
      return
    }
    const distance = Math.max(
      offsetY + header - slot.top - slot.height,
      slot.top - offsetY - height + dock
    )
    const range = distance < 0 ? 'visible' : distance < height - header - dock ? 'near' : null
    if (range !== slot.range) {
      clearTimeout(slot.preload)
      // Let visible images claim the slots first and skip overscan during a fling.
      if (range === 'near' && slot.range === null) {
        slot.preload = setTimeout(() => slot.notify(true), 80)
      } else if (range !== 'near') {
        slot.notify(range === 'visible')
      }
      slot.range = range
    }
  }

  function measure() {
    for (const slot of slots) {
      slot.measure()
    }
  }

  return {
    measure,
    cover(top: number, bottom: number) {
      header = top
      dock = bottom
      slots.forEach(update)
    },
    move(next: PodScrollMetrics) {
      metrics = next
      slots.forEach(update)
    },
    watch(read: (report: (top: number, height: number) => void) => void, notify: Slot['notify']) {
      let revision = 0
      const slot: Slot = {
        top: 0,
        height: 0,
        range: null,
        notify,
        measure() {
          const generation = ++revision
          read((top, height) => {
            if (generation === revision && slots.has(slot)) {
              slot.top = top
              slot.height = height
              update(slot)
            }
          })
        }
      }
      slots.add(slot)
      return () => {
        clearTimeout(slot.preload)
        slots.delete(slot)
      }
    }
  }
}
