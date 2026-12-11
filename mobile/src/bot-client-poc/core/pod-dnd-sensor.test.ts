import { describe, expect, it } from 'vitest'
import {
  POD_SENSOR,
  POD_SENSOR_IDLE,
  podSensorHoldMs,
  podSensorStep,
  podSensorYields,
  type PodPointerKind,
  type PodSensorEffect,
  type PodSensorEvent,
  type PodSensorState
} from './pod-dnd-sensor'

function run(events: PodSensorEvent[]): { state: PodSensorState; effects: PodSensorEffect[] } {
  let state = POD_SENSOR_IDLE
  const effects: PodSensorEffect[] = []
  for (const event of events) {
    const step = podSensorStep(state, event)
    state = step.state
    effects.push(...step.effects)
  }
  return { state, effects }
}

const down = (kind: PodPointerKind, canDrag = true, handle = false): PodSensorEvent => ({
  type: 'down',
  kind,
  point: { x: 100, y: 100 },
  canDrag,
  handle
})
const move = (dx: number, dy = 0): PodSensorEvent => ({
  type: 'move',
  point: { x: 100 + dx, y: 100 + dy }
})

describe('touch', () => {
  it('taps at once when the finger lets go under 8dp', () => {
    expect(run([down('touch'), move(5, 5), { type: 'up' }]).effects).toEqual([
      'press-in',
      'press-out',
      'tap'
    ])
  })

  it('gives the press up to the scroll once the finger moves 8dp before the hold', () => {
    const { effects, state } = run([down('touch'), move(0, POD_SENSOR.touchSlop)])
    expect(effects).toEqual(['press-in', 'press-out'])
    expect(state.phase).toBe('ignored')
    expect(podSensorYields(state)).toBe(true)
    // The hold running out afterwards lifts nothing, and letting go taps nothing.
    expect(run([down('touch'), move(0, 9), { type: 'hold' }, { type: 'up' }]).effects).toEqual([
      'press-in',
      'press-out'
    ])
  })

  it('lifts on the hold and opens the menu on a still release, not on the hold itself', () => {
    const lifted = run([down('touch'), move(3, 2), { type: 'hold' }])
    expect(lifted.effects).toEqual(['press-in', 'press-out', 'lift'])
    expect(lifted.effects).not.toContain('menu')
    expect(podSensorYields(lifted.state)).toBe(false)
    expect(run([down('touch'), { type: 'hold' }, move(5.9), { type: 'up' }]).effects).toEqual([
      'press-in',
      'press-out',
      'lift',
      'unlift',
      'menu'
    ])
  })

  it('starts the drag 6dp after the lift, measured from where it lifted', () => {
    const { effects } = run([
      down('touch'),
      move(7),
      { type: 'hold' },
      move(7.5),
      move(12.9),
      move(13),
      move(40),
      { type: 'up' }
    ])
    expect(effects).toEqual(['press-in', 'press-out', 'lift', 'drag-start', 'drag-move', 'drop'])
  })

  it('never opens the menu when the system cancels a lifted or dragged press', () => {
    expect(run([down('touch'), { type: 'hold' }, { type: 'cancel' }]).effects).toEqual([
      'press-in',
      'press-out',
      'lift',
      'unlift'
    ])
    const dragged = run([down('touch'), { type: 'hold' }, move(20), { type: 'cancel' }])
    expect(dragged.effects).toEqual(['press-in', 'press-out', 'lift', 'drag-start', 'drag-cancel'])
    expect(dragged.effects).not.toContain('menu')
    expect(dragged.state).toEqual(POD_SENSOR_IDLE)
  })

  it('opens the menu on the hold itself where no drag is on offer', () => {
    const state = podSensorStep(POD_SENSOR_IDLE, down('touch', false)).state
    expect(podSensorHoldMs(state)).toBe(POD_SENSOR.menuHoldMs)
    expect(run([down('touch', false), { type: 'hold' }, move(30), { type: 'up' }]).effects).toEqual(
      ['press-in', 'press-out', 'menu']
    )
  })

  it('waits the touch hold, and ignores a second finger', () => {
    const state = podSensorStep(POD_SENSOR_IDLE, down('touch')).state
    expect(podSensorHoldMs(state)).toBe(POD_SENSOR.touchHoldMs)
    expect(POD_SENSOR.touchHoldMs).toBeGreaterThanOrEqual(200)
    expect(POD_SENSOR.touchHoldMs).toBeLessThanOrEqual(230)
    expect(podSensorStep(state, down('touch')).effects).toEqual([])
  })
})

describe('mouse', () => {
  it('drags at once from 6px with the button down, with no hold', () => {
    expect(run([down('mouse'), move(POD_SENSOR.mouseDistance), move(30)]).effects).toEqual([
      'press-in',
      'press-out',
      'drag-start',
      'drag-move'
    ])
  })

  it('selects on a click under 6px', () => {
    expect(run([down('mouse'), move(5), { type: 'up' }]).effects).toEqual([
      'press-in',
      'press-out',
      'tap'
    ])
  })

  it('lifts on a held button and opens the menu on release', () => {
    const state = podSensorStep(POD_SENSOR_IDLE, down('mouse')).state
    expect(podSensorHoldMs(state)).toBe(POD_SENSOR.mouseHoldMs)
    expect(run([down('mouse'), { type: 'hold' }, { type: 'up' }]).effects).toEqual([
      'press-in',
      'press-out',
      'lift',
      'unlift',
      'menu'
    ])
  })

  it('neither drags nor selects past 6px where no drag is on offer', () => {
    expect(run([down('mouse', false), move(10), { type: 'up' }]).effects).toEqual([
      'press-in',
      'press-out'
    ])
  })
})

describe('drag handle', () => {
  it('drags after 4dp with no hold, for touch and mouse alike', () => {
    for (const kind of ['touch', 'mouse'] as const) {
      const state = podSensorStep(POD_SENSOR_IDLE, down(kind, false, true)).state
      expect(podSensorHoldMs(state)).toBeNull()
      expect(run([down(kind, false, true), move(0, 3.9)]).effects).toEqual(['press-in'])
      expect(run([down(kind, false, true), move(0, POD_SENSOR.handleDistance)]).effects).toEqual([
        'press-in',
        'press-out',
        'drag-start'
      ])
    }
  })

  it('does nothing on a tap or a hold', () => {
    expect(run([down('touch', false, true), { type: 'hold' }, { type: 'up' }]).effects).toEqual([
      'press-in',
      'press-out'
    ])
  })
})
