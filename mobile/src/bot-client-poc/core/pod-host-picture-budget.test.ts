import { expect, it } from 'vitest'
import { canAdmit, POD_HOST_MEMORY_CHARS, trimMemory } from './pod-host-picture-budget'
import type { PodHostPicture } from './pod-host-picture-cache'

it('evicts an inactive host then an unpinned row, and avoids reading it back over budget', () => {
  const pic: PodHostPicture = {
    tag: 'upload:1',
    uri: 'x'.repeat(POD_HOST_MEMORY_CHARS / 2),
    tone: 'mid',
    opaque: true,
    color: null
  }
  function memory(ids: string[], active: boolean) {
    return {
      pictures: new Map(ids.map((id) => [id, pic])),
      wanted: new Map((active ? ids : []).map((id) => [id, pic.tag])),
      pinned: new Set(['pinned']),
      touched: active ? 2 : 1,
      sizes: new Map(ids.map((id) => [id, { tag: pic.tag, length: pic.uri.length }])),
      publish(next: Map<string, PodHostPicture>) {
        this.pictures = next
      }
    }
  }
  const previous = memory(['old'], false)
  const current = memory(['first', 'last', 'pinned'], true)
  trimMemory([previous, current])
  expect(previous.pictures.size).toBe(0)
  expect([...current.pictures.keys()]).toEqual(['first', 'pinned'])
  expect(canAdmit([current], current, 'last', pic.tag)).toBe(false)
  current.pictures.delete('first')
  expect(canAdmit([current], current, 'last', pic.tag)).toBe(true)
})
