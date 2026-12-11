import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import {
  createPodChatMarkStore,
  POD_HIDDEN_CHATS_STORAGE_KEY,
  POD_OPEN_SUBCHATS_STORAGE_KEY,
  podHostChatMarksKey
} from '../core/pod-chat-marks'
import { usePodChatMarks, type PodChatMarkStores } from './use-pod-chat-marks'

vi.mock('@react-native-async-storage/async-storage', () => ({ default: {} }))

let tree: ReactTestRenderer | undefined
afterEach(() => {
  act(() => tree?.unmount())
  tree = undefined
})

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

/** A storage whose reads wait until a test lets them go, and whose writes are recorded in order. */
function slowStorage() {
  const reads = new Map<string, ReturnType<typeof deferred<string | null>>>()
  const writes: [string, string][] = []
  const read = (key: string) => {
    const waiting = reads.get(key) ?? deferred<string | null>()
    reads.set(key, waiting)
    return waiting
  }
  return {
    storage: {
      getItem: (key: string) => read(key).promise,
      setItem: async (key: string, value: string) => {
        writes.push([key, value])
      }
    },
    finish: async (key: string, value: string | null) => {
      await act(async () => read(key).resolve(value))
    },
    writes
  }
}

function hostStores(storage: ReturnType<typeof slowStorage>['storage'], hostId: string) {
  return {
    hidden: createPodChatMarkStore(
      storage,
      podHostChatMarksKey(POD_HIDDEN_CHATS_STORAGE_KEY, hostId)
    ),
    kept: createPodChatMarkStore(
      storage,
      podHostChatMarksKey(POD_OPEN_SUBCHATS_STORAGE_KEY, hostId)
    )
  } satisfies PodChatMarkStores
}

it('keeps each host apart and puts an early change on top of the marks it saved', async () => {
  const slow = slowStorage()
  const a = hostStores(slow.storage, 'a')
  const b = hostStores(slow.storage, 'b')
  let marks!: ReturnType<typeof usePodChatMarks>
  function Screen({ stores, hostId }: { stores: PodChatMarkStores; hostId: string }) {
    marks = usePodChatMarks({ demo: false, hostId, stores })
    return null
  }
  act(() => {
    tree = create(<Screen stores={a} hostId="a" />)
  })
  // Hidden before the saved marks are read: it lands on top of them, not over them.
  act(() => marks.hide('bot', ['run-1']))
  expect(marks.hidden.get('bot')).toEqual(['run-1'])
  act(() => tree?.update(<Screen stores={b} hostId="b" />))
  expect(marks.hidden.size).toBe(0)
  await slow.finish('podchat.hiddenChats.v1.a', '{"bot":["old"]}')
  await slow.finish('podchat.openSubchats.v1.a', null)
  // Host a's late read never shows on host b.
  expect(marks.hidden.size).toBe(0)
  await slow.finish('podchat.hiddenChats.v1.b', '{"bot":["b-run"]}')
  await slow.finish('podchat.openSubchats.v1.b', '{"bot":["tab"]}')
  expect(marks.hidden.get('bot')).toEqual(['b-run'])
  expect(marks.kept.get('bot')).toEqual(['tab'])
  // Hiding a kept tab takes it off the tabs; the writes go out in order, each under its host's key.
  act(() => marks.hide('bot', ['tab']))
  act(() => marks.unhide('bot', ['b-run']))
  await act(async () => {})
  expect(slow.writes).toEqual([
    ['podchat.hiddenChats.v1.a', '{"bot":["old","run-1"]}'],
    ['podchat.hiddenChats.v1.b', '{"bot":["b-run","tab"]}'],
    ['podchat.openSubchats.v1.b', '{}'],
    ['podchat.hiddenChats.v1.b', '{"bot":["tab"]}']
  ])
})

it('forgets a deleted chat from both marks, and keeps a phone-made chat open', async () => {
  const slow = slowStorage()
  const stores = hostStores(slow.storage, 'h')
  let marks!: ReturnType<typeof usePodChatMarks>
  function Screen() {
    marks = usePodChatMarks({ demo: false, hostId: 'h', stores })
    return null
  }
  act(() => {
    tree = create(<Screen />)
  })
  await slow.finish('podchat.hiddenChats.v1.h', '{"bot":["gone","quiet"]}')
  await slow.finish('podchat.openSubchats.v1.h', '{"bot":["gone"]}')
  act(() => marks.keep('bot', ['made-here']))
  act(() => marks.forget('bot', ['gone']))
  expect(marks.hidden.get('bot')).toEqual(['quiet'])
  expect(marks.kept.get('bot')).toEqual(['made-here'])
  act(() => marks.release('bot', ['made-here']))
  expect(marks.kept.get('bot')).toBeUndefined()
})
