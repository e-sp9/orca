import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import type { PodPinnedStore } from '../core/pod-pinned-store'
import { podAsyncPinnedStore, usePodPinned } from './use-pod-pinned'

const storage = vi.hoisted(() => ({
  getItem: vi.fn<(key: string) => Promise<string | null>>(),
  setItem: vi.fn<(key: string, value: string) => Promise<void>>()
}))
vi.mock('@react-native-async-storage/async-storage', () => ({ default: storage }))

const hostKey = 'podchat.pinnedBotIds.v1.host'
let tree: ReactTestRenderer | undefined

afterEach(() => {
  act(() => tree?.unmount())
  tree = undefined
  vi.resetAllMocks()
})

function mountPins(store: PodPinnedStore, initial?: readonly string[]) {
  let pins!: ReturnType<typeof usePodPinned>
  function Screen({ store }: { store: PodPinnedStore }) {
    pins = usePodPinned(store, initial)
    return null
  }
  act(() => {
    tree = create(<Screen store={store} />)
  })
  return {
    get ids() {
      return pins.pinnedIds
    },
    toggle: (id: string) =>
      act(() => {
        pins.toggle(id)
      }),
    move: (id: string, delta: -1 | 1, shown: readonly string[]) =>
      act(() => pins.move(id, delta, shown)),
    switchStore: (next: PodPinnedStore) => act(() => tree?.update(<Screen store={next} />))
  }
}

function delayNextLoad() {
  const load = Promise.withResolvers<string | null>()
  storage.getItem.mockReturnValueOnce(load.promise)
  return (ids: string[]) => act(async () => load.resolve(JSON.stringify(ids)))
}

it('keeps saved pins when pinning another bot before the read completes', async () => {
  const finishLoad = delayNextLoad()
  const pins = mountPins(podAsyncPinnedStore('host'))

  pins.toggle('research')
  expect(pins.ids).toEqual(['research'])
  const writesWhileLoading = storage.setItem.mock.calls.length

  await finishLoad(['release', 'design'])
  expect(pins.ids).toEqual(['release', 'design', 'research'])
  expect(writesWhileLoading).toBe(0)
  expect(storage.setItem.mock.calls).toEqual([[hostKey, '["release","design","research"]']])
})

it('applies pin and unpin intent in order, including pins already in storage', async () => {
  const finishLoad = delayNextLoad()
  const pins = mountPins(podAsyncPinnedStore('host'), ['release'])

  pins.toggle('release')
  pins.toggle('design')
  pins.toggle('research')
  pins.toggle('research')
  pins.toggle('research')
  expect(pins.ids).toEqual(['design', 'research'])

  await finishLoad(['release', 'design', 'ops'])
  expect(pins.ids).toEqual(['design', 'ops', 'research'])
  expect(storage.setItem.mock.calls).toEqual([[hostKey, '["design","ops","research"]']])
})

it('isolates pending operations by host and saves normal operations immediately', async () => {
  const finishOldLoad = delayNextLoad()
  const finishNewLoad = delayNextLoad()
  const pins = mountPins(podAsyncPinnedStore('host'))
  pins.toggle('research')
  pins.switchStore(podAsyncPinnedStore('other'))
  pins.toggle('ops')
  await finishNewLoad(['design'])
  await finishOldLoad(['release'])
  expect(pins.ids).toEqual(['design', 'ops'])

  await act(async () => pins.toggle('ops'))
  expect(pins.ids).toEqual(['design'])
  expect(storage.setItem.mock.calls).toEqual([
    ['podchat.pinnedBotIds.v1.other', '["design","ops"]'],
    [hostKey, '["release","research"]'],
    ['podchat.pinnedBotIds.v1.other', '["design"]']
  ])
})

it('keeps local changes without overwriting unreadable storage after a read error', async () => {
  const load = Promise.withResolvers<string | null>()
  storage.getItem.mockReturnValueOnce(load.promise)
  const pins = mountPins(podAsyncPinnedStore('host'))

  pins.toggle('research')
  await act(async () => load.reject(new Error('read failed')))
  pins.toggle('design')

  expect(pins.ids).toEqual(['research', 'design'])
  expect(storage.setItem).not.toHaveBeenCalled()
})

it('keeps merged pins after a failed write and includes them in the next save', async () => {
  const finishLoad = delayNextLoad()
  storage.setItem.mockRejectedValueOnce(new Error('write failed'))
  const pins = mountPins(podAsyncPinnedStore('host'))
  pins.toggle('research')

  await finishLoad(['design', 'ops', 'release'])
  expect(pins.ids).toEqual(['design', 'ops', 'release', 'research'])
  pins.toggle('release')
  expect(pins.ids).toEqual(['design', 'ops', 'research'])
  expect(storage.setItem.mock.calls).toEqual([
    [hostKey, '["design","ops","release","research"]'],
    [hostKey, '["design","ops","research"]']
  ])
})

it('moves a pin along the stage, also before the saved pins were read', async () => {
  const finishLoad = delayNextLoad()
  const pins = mountPins(podAsyncPinnedStore('host'), ['release', 'design'])

  pins.move('design', -1, ['release', 'design'])
  expect(pins.ids).toEqual(['design', 'release'])
  expect(storage.setItem).not.toHaveBeenCalled()

  await finishLoad(['release', 'ops', 'design'])
  expect(pins.ids).toEqual(['design', 'ops', 'release'])
  pins.move('release', -1, ['design', 'release'])
  expect(pins.ids).toEqual(['release', 'ops', 'design'])
  expect(storage.setItem.mock.calls).toEqual([
    [hostKey, '["design","ops","release"]'],
    [hostKey, '["release","ops","design"]']
  ])
})

it('refuses a tenth pin without touching storage', async () => {
  const nine = Array.from({ length: 9 }, (_, index) => `bot-${index}`)
  storage.getItem.mockResolvedValueOnce(JSON.stringify(nine))
  const pins = mountPins(podAsyncPinnedStore('host'))
  await act(async () => {})

  pins.toggle('one-more')
  expect(pins.ids).toEqual(nine)
  expect(storage.setItem).not.toHaveBeenCalled()
})

it('shares a delayed read and queues writes across A → B → A', async () => {
  const finishA = delayNextLoad()
  const finishB = delayNextLoad()
  const firstWrite = Promise.withResolvers<void>()
  const saved = new Map<string, string>()
  storage.setItem.mockImplementation(async (key, value) => {
    saved.set(key, value)
  })
  storage.setItem.mockImplementationOnce(async (key, value) => {
    await firstWrite.promise
    saved.set(key, value)
  })
  const pins = mountPins(podAsyncPinnedStore('host'))
  pins.toggle('first-edit')
  pins.switchStore(podAsyncPinnedStore('other'))
  await finishB(['from-other'])
  pins.switchStore(podAsyncPinnedStore('host'))
  pins.toggle('second-edit')
  await finishA(['saved'])
  expect(pins.ids).toEqual(['saved', 'first-edit', 'second-edit'])
  expect(storage.getItem.mock.calls).toEqual([[hostKey], ['podchat.pinnedBotIds.v1.other']])

  pins.switchStore(podAsyncPinnedStore('other'))
  pins.switchStore(podAsyncPinnedStore('host'))
  pins.toggle('third-edit')
  expect(storage.setItem.mock.calls).toEqual([[hostKey, '["saved","first-edit","second-edit"]']])
  await act(async () => firstWrite.resolve())
  expect(saved.get(hostKey)).toBe('["saved","first-edit","second-edit","third-edit"]')
})
