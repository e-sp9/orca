import { expect, it } from 'vitest'
import { podDragNoteOffset, podDragOverlayX } from './pod-drag-overlay-position'

it('anchors the measured badge 8dp above a lifted row or a transformed tile', () => {
  expect(podDragNoteOffset(0, 72, 30)).toBeCloseTo(-39.44)
  expect(podDragNoteOffset(-44, 160, 30)).toBeCloseTo(-85.2)
})

it('clamps the chip using its own width, including when it fills the available pane', () => {
  const chip = podDragOverlayX(320, 144, 40)
  expect(chip.inputRange).toEqual([40, 200])
  expect(chip.outputRange).toEqual([8, 168])
  expect(chip.extrapolate).toBe('clamp')
  expect(podDragOverlayX(320, 304, 40).outputRange).toEqual([8, 8])
})
