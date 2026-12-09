import { expect, it } from 'vitest'
import { POD_LAYER, podTopLayer } from '../core/pod-overlay-order'

it('picks the highest layer, the newest within a level', () => {
  expect(podTopLayer([])).toBeNull()
  const sheet = { level: POD_LAYER.sheet, name: 'sheet' }
  const menu = { level: POD_LAYER.popover, name: 'menu' }
  const profile = { level: POD_LAYER.profile, name: 'profile' }
  expect(podTopLayer([menu, profile, sheet])).toBe(sheet)
  expect(podTopLayer([profile, menu])).toBe(menu)
  const later = { level: POD_LAYER.sheet, name: 'later' }
  expect(podTopLayer([sheet, later, profile])).toBe(later)
})
