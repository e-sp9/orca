// Where a dragged bot, pill or group row is over, kept pure so the thresholds are tested without a
// renderer. Every decision reads the slots measured when the drag began (where each item sits in
// the settled order), never where an item is part-way through sliding aside: judging by moving
// items feeds each slide back into the next decision and makes a boundary shiver.
//   Slots    — a dragged item takes a new slot only once its centre is inside that slot's core
//              (POD_DND_CORE of its half-size, 15% past the line between two slots). Back over the
//              old slot it has to reach that slot's core again, so a finger resting on a boundary
//              never swaps it back and forth.
//   Zones    — the pinned stage, the list, the group pills: a drag leaves the zone it is in only
//              once it is POD_DND_ZONE_MARGIN past that zone's edge.
//   Scroll   — near the top or bottom of a scrolled list, the list scrolls faster the closer the
//              finger is to the edge.
export type PodPoint = { x: number; y: number }
export type PodRect = { x: number; y: number; width: number; height: number }
export type PodAxis = 'x' | 'y' | 'xy'

/** A slot's core: this share of its half-width and half-height around its centre. */
export const POD_DND_CORE = 0.7
/** How far past a zone's edge a drag goes before it leaves the zone (dp). */
export const POD_DND_ZONE_MARGIN = 18
/** The band along a scrolled list's top and bottom edges that scrolls it (dp). */
export const POD_DND_EDGE = 56
/** The fastest an edge scrolls, with the finger at (or past) the edge (dp per ms). */
export const POD_DND_SCROLL_MAX = 1.2
/** A spring that settles without bouncing: items glide aside and stop where they belong. */
export const POD_DND_SPRING = { stiffness: 340, damping: 28, mass: 0.85 } as const
/** A dropped item glides into its slot this fast (ms). */
export const POD_DND_LAND_MS = 170
/** A lifted item grows this much. */
export const POD_DND_LIFT_SCALE = 1.04

export function podDistance(a: PodPoint, b: PodPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

export function podCentre(rect: PodRect): PodPoint {
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
}

export function podRectContains(rect: PodRect, point: PodPoint): boolean {
  return (
    point.x >= rect.x &&
    point.x <= rect.x + rect.width &&
    point.y >= rect.y &&
    point.y <= rect.y + rect.height
  )
}

export function podInflate(rect: PodRect, by: number): PodRect {
  return {
    x: rect.x - by,
    y: rect.y - by,
    width: rect.width + 2 * by,
    height: rect.height + 2 * by
  }
}

export function podOffsetRect(rect: PodRect, dx: number, dy: number): PodRect {
  return { ...rect, x: rect.x + dx, y: rect.y + dy }
}

/** Whether `point` is inside `rect`'s core along `axis` (a list only looks along its length). */
export function podInCore(
  rect: PodRect,
  point: PodPoint,
  axis: PodAxis = 'xy',
  core: number = POD_DND_CORE
): boolean {
  const centre = podCentre(rect)
  const inX = Math.abs(point.x - centre.x) <= (rect.width / 2) * core
  const inY = Math.abs(point.y - centre.y) <= (rect.height / 2) * core
  return axis === 'x' ? inX : axis === 'y' ? inY : inX && inY
}

function axisDistance(rect: PodRect, point: PodPoint, axis: PodAxis): number {
  const centre = podCentre(rect)
  if (axis === 'x') {
    return Math.abs(point.x - centre.x)
  }
  return axis === 'y' ? Math.abs(point.y - centre.y) : podDistance(centre, point)
}

/**
 * The slot a dragged item's centre is over. It moves to another slot only inside that slot's core;
 * anywhere else (between cores, past the ends) it stays where it is. With no slot yet (it has just
 * come in from another zone) it takes the nearest one.
 */
export function podOverIndex(
  slots: readonly PodRect[],
  current: number | null,
  centre: PodPoint,
  axis: PodAxis = 'xy',
  core: number = POD_DND_CORE
): number | null {
  if (slots.length === 0) {
    return null
  }
  for (let index = 0; index < slots.length; index += 1) {
    const slot = slots[index]
    if (index !== current && slot && podInCore(slot, centre, axis, core)) {
      return index
    }
  }
  if (current !== null && current >= 0 && current < slots.length) {
    return current
  }
  let nearest = 0
  let best = Number.POSITIVE_INFINITY
  slots.forEach((slot, index) => {
    const distance = axisDistance(slot, centre, axis)
    if (distance < best) {
      best = distance
      nearest = index
    }
  })
  return nearest
}

export type PodZone<T extends string> = { id: T; rect: PodRect }

/**
 * The zone a drag is in. It stays in the zone it was in until it is `margin` past that zone's
 * edge; then it is in whichever zone it is over, or none.
 */
export function podZoneAt<T extends string>(
  zones: readonly PodZone<T>[],
  current: T | null,
  point: PodPoint,
  margin: number = POD_DND_ZONE_MARGIN
): T | null {
  const held = current === null ? undefined : zones.find((zone) => zone.id === current)
  if (held && podRectContains(podInflate(held.rect, margin), point)) {
    return held.id
  }
  return zones.find((zone) => zone.id !== current && podRectContains(zone.rect, point))?.id ?? null
}

/** Offsets of items of these sizes laid one after another with `gap` between, from `start`. */
export function podSequence(sizes: readonly number[], start: number, gap: number): number[] {
  const offsets: number[] = []
  let at = start
  for (const size of sizes) {
    offsets.push(at)
    at += size + gap
  }
  return offsets
}

/** `items` with the one at `from` moved to `to` (both clamped). */
export function podMoved<T>(items: readonly T[], from: number, to: number): T[] {
  const rest = items.filter((_, index) => index !== from)
  if (rest.length === items.length) {
    return rest
  }
  const at = Math.max(0, Math.min(to, rest.length))
  return [...rest.slice(0, at), ...items.slice(from, from + 1), ...rest.slice(at)]
}

/** `items` with `item` put in at `at` (clamped). */
export function podInserted<T>(items: readonly T[], item: T, at: number): T[] {
  const next = [...items]
  next.splice(Math.max(0, Math.min(at, next.length)), 0, item)
  return next
}

/**
 * How far each item slides: from its own slot to the slot of its place in `order` (item ids in
 * their new order, laid out in `targets`). Items not in `order` stay put.
 */
export function podSlides(
  own: ReadonlyMap<string, PodRect>,
  order: readonly string[],
  targets: readonly PodRect[]
): Map<string, PodPoint> {
  const slides = new Map<string, PodPoint>()
  order.forEach((id, index) => {
    const from = own.get(id)
    const to = targets[index]
    if (from && to) {
      slides.set(id, { x: to.x - from.x, y: to.y - from.y })
    }
  })
  for (const id of own.keys()) {
    if (!slides.has(id)) {
      slides.set(id, { x: 0, y: 0 })
    }
  }
  return slides
}

/**
 * How fast a scrolled list scrolls under a drag at `pointer` (dp per ms; negative scrolls back):
 * nothing outside the edge bands, then faster the deeper into a band, easing in so the scroll
 * starts gently. A list too short for two bands shares its height between them.
 */
export function podAutoScrollVelocity(
  pointer: number,
  start: number,
  end: number,
  edge: number = POD_DND_EDGE,
  max: number = POD_DND_SCROLL_MAX
): number {
  const band = Math.min(edge, Math.max(0, (end - start) / 3))
  if (band <= 0) {
    return 0
  }
  const depth = (into: number) => {
    const share = Math.min(1, Math.max(0, 1 - into / band))
    return max * share * share
  }
  if (pointer < start + band) {
    return -depth(pointer - start)
  }
  if (pointer > end - band) {
    return depth(end - pointer)
  }
  return 0
}

/** The scroll offset after `ms` at `velocity`, kept inside 0…`maxOffset`. */
export function podAutoScrollStep(
  offset: number,
  velocity: number,
  ms: number,
  maxOffset: number
): number {
  return Math.min(Math.max(0, maxOffset), Math.max(0, offset + velocity * ms))
}
