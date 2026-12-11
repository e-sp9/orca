// How one press on a draggable bot, pill or row becomes a tap, a quick menu, a scroll or a drag,
// kept pure so the thresholds are tested without a renderer (the dnd-kit split of a mouse sensor,
// a touch sensor and a drag handle):
//   touch   — a finger that moves 8dp before the hold is a scroll and the item lets it go; one
//             that stays put for the hold lifts the item, and from there 6dp starts the drag while
//             letting go opens the quick menu.
//   mouse   — 6px with the button down drags at once (the wheel scrolls, so nothing waits); a
//             click under 6px selects; holding still lifts and opens the menu on release, as a
//             long press did.
//   handle  — a grip made for dragging (the ≡ of a group row) drags after 4dp, with no hold.
// Without a drag on offer (search, filters) the hold opens the menu at once, as before.
import { podDistance, type PodPoint } from './pod-dnd'

export type PodPointerKind = 'touch' | 'mouse'

export const POD_SENSOR = {
  /** Further than this before the hold, a finger is scrolling (dp). */
  touchSlop: 8,
  /** A held finger lifts the item after this long (ms). */
  touchHoldMs: 220,
  /** A lifted item starts its drag once the finger moves this far from where it lifted (dp). */
  liftSlop: 6,
  /** A mouse drags (and a click no longer selects) from this far (px). */
  mouseDistance: 6,
  /** A held mouse button lifts the item, for the quick menu on release (ms). */
  mouseHoldMs: 220,
  /** A drag handle drags from this far, with no hold (dp). */
  handleDistance: 4,
  /** With no drag on offer, a hold opens the menu once it lasts this long (ms), as before. */
  menuHoldMs: 380
} as const

export type PodSensorState =
  | { phase: 'idle' }
  /** Down, before the hold: a tap if it lets go here. */
  | {
      phase: 'pressing'
      kind: PodPointerKind
      handle: boolean
      canDrag: boolean
      start: PodPoint
      point: PodPoint
    }
  /** Held still: lifted under the finger, a drag or the quick menu next. */
  | { phase: 'lifted'; kind: PodPointerKind; from: PodPoint }
  | { phase: 'dragging' }
  /** Given up on (a scroll took it, or the menu opened on the hold): nothing until it ends. */
  | { phase: 'ignored' }

export type PodSensorEvent =
  | { type: 'down'; kind: PodPointerKind; point: PodPoint; handle?: boolean; canDrag: boolean }
  | { type: 'move'; point: PodPoint }
  /** The hold's timer ran out. */
  | { type: 'hold' }
  | { type: 'up' }
  /** The system took the touch (a scroll view, a call, the back gesture). */
  | { type: 'cancel' }

export type PodSensorEffect =
  | 'press-in'
  | 'press-out'
  | 'tap'
  | 'lift'
  /** A lifted item settles back without a drag (before the menu opens, or on a cancel). */
  | 'unlift'
  | 'menu'
  | 'drag-start'
  | 'drag-move'
  | 'drop'
  | 'drag-cancel'

export const POD_SENSOR_IDLE: PodSensorState = { phase: 'idle' }

/** How long the hold waits for this press; null when nothing waits (a handle). */
export function podSensorHoldMs(state: PodSensorState): number | null {
  if (state.phase !== 'pressing' || state.handle) {
    return null
  }
  if (!state.canDrag) {
    return POD_SENSOR.menuHoldMs
  }
  return state.kind === 'mouse' ? POD_SENSOR.mouseHoldMs : POD_SENSOR.touchHoldMs
}

/** Whether the press still lets a scroll view take it (before it lifted or started a drag). */
export function podSensorYields(state: PodSensorState): boolean {
  return state.phase === 'idle' || state.phase === 'pressing' || state.phase === 'ignored'
}

type Step = { state: PodSensorState; effects: PodSensorEffect[] }

const IGNORED: PodSensorState = { phase: 'ignored' }

function onMove(state: PodSensorState, point: PodPoint): Step {
  switch (state.phase) {
    case 'pressing': {
      const moved = podDistance(state.start, point)
      if (state.handle) {
        return moved >= POD_SENSOR.handleDistance
          ? { state: { phase: 'dragging' }, effects: ['press-out', 'drag-start'] }
          : { state, effects: [] }
      }
      if (state.kind === 'mouse' && state.canDrag && moved >= POD_SENSOR.mouseDistance) {
        return { state: { phase: 'dragging' }, effects: ['press-out', 'drag-start'] }
      }
      const slop = state.kind === 'mouse' ? POD_SENSOR.mouseDistance : POD_SENSOR.touchSlop
      return moved >= slop
        ? { state: IGNORED, effects: ['press-out'] }
        : { state: { ...state, point }, effects: [] }
    }
    case 'lifted':
      return podDistance(state.from, point) >= POD_SENSOR.liftSlop
        ? { state: { phase: 'dragging' }, effects: ['drag-start'] }
        : { state, effects: [] }
    case 'dragging':
      return { state, effects: ['drag-move'] }
    case 'idle':
    case 'ignored':
      return { state, effects: [] }
  }
}

function onUp(state: PodSensorState): Step {
  switch (state.phase) {
    case 'pressing':
      return {
        state: POD_SENSOR_IDLE,
        effects: state.handle ? ['press-out'] : ['press-out', 'tap']
      }
    case 'lifted':
      return { state: POD_SENSOR_IDLE, effects: ['unlift', 'menu'] }
    case 'dragging':
      return { state: POD_SENSOR_IDLE, effects: ['drop'] }
    case 'idle':
    case 'ignored':
      return { state: POD_SENSOR_IDLE, effects: [] }
  }
}

function onCancel(state: PodSensorState): Step {
  switch (state.phase) {
    case 'pressing':
      return { state: POD_SENSOR_IDLE, effects: ['press-out'] }
    case 'lifted':
      return { state: POD_SENSOR_IDLE, effects: ['unlift'] }
    case 'dragging':
      return { state: POD_SENSOR_IDLE, effects: ['drag-cancel'] }
    case 'idle':
    case 'ignored':
      return { state: POD_SENSOR_IDLE, effects: [] }
  }
}

export function podSensorStep(state: PodSensorState, event: PodSensorEvent): Step {
  switch (event.type) {
    case 'down':
      // A second finger while one is down changes nothing.
      if (state.phase !== 'idle') {
        return { state, effects: [] }
      }
      return {
        state: {
          phase: 'pressing',
          kind: event.kind,
          handle: event.handle === true,
          canDrag: event.canDrag || event.handle === true,
          start: event.point,
          point: event.point
        },
        effects: ['press-in']
      }
    case 'move':
      return onMove(state, event.point)
    case 'hold':
      if (state.phase !== 'pressing' || state.handle) {
        return { state, effects: [] }
      }
      if (!state.canDrag) {
        return { state: IGNORED, effects: ['press-out', 'menu'] }
      }
      return {
        state: { phase: 'lifted', kind: state.kind, from: state.point },
        effects: ['press-out', 'lift']
      }
    case 'up':
      return onUp(state)
    case 'cancel':
      return onCancel(state)
  }
}
