import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import { createMockPodChat } from '../adapters/mock-pod-chat'
import { podTapPick } from '../core/pod-ask-answer'
import type { PodChatFacade, PodTranscriptListener } from '../core/pod-chat-facade'
import type { PodAskMessage, PodThread, PodWriteOutcome } from '../core/pod-chat-model'
import { createPodPinnedStore, podHostPinnedKey } from '../core/pod-pinned-store'
import { usePodToast } from './PodToast'
import { usePodChatActions } from './use-pod-chat-actions'
import { usePodItemAsks, usePodThreads, usePodTranscript } from './use-pod-chat-data'
import { usePodPinned } from './use-pod-pinned'

vi.mock('react-native', () => ({ StyleSheet: { create: (styles: unknown) => styles } }))
vi.mock('@react-native-async-storage/async-storage', () => ({ default: {} }))

let tree: ReactTestRenderer | undefined
afterEach(() => {
  act(() => tree?.unmount())
  tree = undefined
  vi.useRealTimers()
})

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

it('isolates pinned ids and ignores delayed loads from a previous storage generation', async () => {
  const old = deferred<string | null>()
  const next = deferred<string | null>()
  const saved = new Map<string, string>()
  const setItem = async (key: string, value: string) => {
    saved.set(key, value)
  }
  const a = createPodPinnedStore({ getItem: () => old.promise, setItem }, podHostPinnedKey('a'))
  const b = createPodPinnedStore({ getItem: () => next.promise, setItem }, podHostPinnedKey('b'))
  let pins!: ReturnType<typeof usePodPinned>
  function Screen({ store }: { store: typeof a }) {
    pins = usePodPinned(store)
    return null
  }
  act(() => {
    tree = create(<Screen store={a} />)
  })
  act(() => pins.toggle('pin-a'))
  act(() => tree?.update(<Screen store={b} />))
  expect(pins.pinnedIds).toEqual([])
  await act(async () => old.resolve('["late-a"]'))
  expect(pins.pinnedIds).toEqual([])
  await act(async () => next.resolve('["pin-b"]'))
  expect(pins.pinnedIds).toEqual(['pin-b'])
  act(() => pins.toggle('new-b'))
  expect([...saved]).toEqual([
    ['podchat.pinnedBotIds.v1.a', '["pin-a"]'],
    ['podchat.pinnedBotIds.v1.b', '["pin-b","new-b"]']
  ])
})

const prompt: PodAskMessage = {
  id: 'ask',
  itemId: 'ask',
  revision: 1,
  kind: 'ask',
  state: 'pending',
  questions: [],
  answered: {},
  at: 0
}
const pick = podTapPick(prompt, 'yes')
const ignore = () => {}

function mountChat(facade: PodChatFacade) {
  let current!: {
    actions: ReturnType<typeof usePodChatActions>
    transcript: ReturnType<typeof usePodTranscript>
    threads: ReturnType<typeof usePodThreads>
    items: ReturnType<typeof usePodItemAsks>
  }
  function Screen({ botId, chatId }: { botId: string; chatId: string }) {
    const transcript = usePodTranscript(facade, botId, chatId)
    const threads = usePodThreads(facade, botId)
    const items = usePodItemAsks(facade, botId, chatId, chatId)
    const actions = usePodChatActions({
      facade,
      chatId,
      scope: JSON.stringify([botId, chatId]),
      pickImages: undefined,
      showToast: ignore,
      onNoPicker: ignore,
      onAnswered: (_, unknown) => {
        threads.reload()
        items.reload()
        if (unknown) {
          transcript.reload()
        }
      },
      transcriptRead: transcript.read,
      itemsRead: items.read
    })
    current = { actions, transcript, threads, items }
    return null
  }
  return {
    async select(botId: string, chatId: string) {
      await act(async () => {
        if (tree) {
          tree.update(<Screen botId={botId} chatId={chatId} />)
        } else {
          tree = create(<Screen botId={botId} chatId={chatId} />)
        }
      })
    },
    get current() {
      return current
    }
  }
}

it('keeps delta and end events from settling an unknown answer and explicitly requests a fresh snapshot', async () => {
  const listeners: PodTranscriptListener[] = []
  const answer = deferred<PodWriteOutcome>()
  const mounted = mountChat({
    ...createMockPodChat(),
    answer: () => answer.promise,
    openTranscript: (_, listener) => {
      listeners.push(listener)
      return ignore
    }
  })
  const transcript = { chatId: 'a', fence: 1, messages: [prompt], replying: false, ended: false }
  await mounted.select('bot', 'a')
  act(() => listeners[0]?.(transcript, true))
  let sent!: Promise<void>
  act(() => {
    sent = mounted.current.actions.answer(prompt, pick)
  })
  await act(async () => {
    answer.resolve({ status: 'unknown' })
    await sent
  })
  expect(listeners).toHaveLength(2)
  act(() => {
    listeners[0]?.(transcript, true)
    listeners[1]?.(transcript, false)
    listeners[1]?.({ ...transcript, ended: true }, false)
  })
  expect(mounted.current.actions.answers.get(prompt.id)?.phase).toBe('unknown')
  act(() => listeners[1]?.(transcript, true))
  expect(mounted.current.actions.answers.has(prompt.id)).toBe(false)
})

it('keeps the new chat reads when the previous chat answer completes out of order', async () => {
  const answer = deferred<PodWriteOutcome>()
  const threads = deferred<PodThread[]>()
  const listeners = new Map<string, PodTranscriptListener>()
  const calls: string[] = []
  const mounted = mountChat({
    ...createMockPodChat(),
    answer: () => answer.promise,
    listThreads: (bot) => {
      calls.push(bot)
      return bot === 'b' ? threads.promise : Promise.resolve([])
    },
    listItemAsks: async (_, chat) => {
      calls.push(chat ?? '')
      return []
    },
    openTranscript: (chat, listener) => {
      listeners.set(chat, listener)
      return ignore
    }
  })
  await mounted.select('a', 'chat-a')
  const old = mounted.current
  let sent!: Promise<void>
  act(() => {
    sent = old.actions.answer(prompt, pick)
  })
  await mounted.select('b', 'chat-b')
  await act(async () => {
    answer.resolve({ status: 'unknown' })
    await sent
    old.threads.reload()
    old.items.reload()
    old.transcript.reload()
  })
  const current: PodThread = {
    chatId: 'chat-b',
    itemsChatId: 'chat-b',
    title: 'B',
    home: true,
    live: 'idle',
    lastActiveAt: 0,
    preview: null,
    closed: false
  }
  await act(async () => {
    threads.resolve([current])
    listeners.get('chat-b')?.(
      { chatId: 'chat-b', fence: 1, messages: [], replying: false, ended: false },
      true
    )
    listeners.get('chat-a')?.(
      { chatId: 'chat-a', fence: 1, messages: [prompt], replying: false, ended: false },
      true
    )
  })
  expect(calls).toEqual(['a', 'chat-a', 'b', 'chat-b'])
  expect(mounted.current.threads.threads).toEqual([current])
  expect(mounted.current.transcript.transcript?.chatId).toBe('chat-b')
  expect(mounted.current.items.read?.messages).toEqual([])
  expect(mounted.current.actions.answers.size).toBe(0)
})

it('does not schedule a toast after the screen unmounts', () => {
  vi.useFakeTimers()
  let notify!: (message: string) => void
  function Screen() {
    notify = usePodToast().showToast
    return null
  }
  act(() => {
    tree = create(<Screen />)
  })
  act(() => notify('while mounted'))
  expect(vi.getTimerCount()).toBe(1)
  act(() => tree?.unmount())
  tree = undefined
  notify('late')
  expect(vi.getTimerCount()).toBe(0)
})
