import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import { createMockPodChat } from '../adapters/mock-pod-chat'
import { podTapPick } from '../core/pod-ask-answer'
import type { PodChatFacade, PodTranscriptListener } from '../core/pod-chat-facade'
import type {
  PodAskMessage,
  PodBot,
  PodHostLink,
  PodImageDraft,
  PodPickedImages,
  PodThread,
  PodTranscript,
  PodVisualMessage,
  PodVisualRead,
  PodWriteOutcome
} from '../core/pod-chat-model'
import { POD_IMAGE_MAX_COUNT } from '../core/pod-image-fit'
import { createPodPinnedStore, podHostPinnedKey } from '../core/pod-pinned-store'
import { POD_SWITCH_INTERRUPTED, PodReadError, podRetryRead } from '../core/pod-read-recovery'
import { usePodToast } from './PodToast'
import { usePodChatActions } from './use-pod-chat-actions'
import { usePodBots } from './use-pod-bots'
import { usePodItemAsks, usePodTranscript } from './use-pod-chat-data'
import { usePodThreads } from './use-pod-thread-list'
import { usePodConversationReload } from './use-pod-conversation-reload'
import { usePodThreadCreation } from './use-pod-thread-creation'
import { usePodChatSheet } from './use-pod-chat-sheet'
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
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((done, fail) => {
    resolve = done
    reject = fail
  })
  return { promise, resolve, reject }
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
  act(() => {
    pins.toggle('pin-a')
  })
  act(() => tree?.update(<Screen store={b} />))
  expect(pins.pinnedIds).toEqual([])
  await act(async () => old.resolve('["late-a"]'))
  expect(pins.pinnedIds).toEqual([])
  await act(async () => next.resolve('["pin-b"]'))
  expect(pins.pinnedIds).toEqual(['pin-b'])
  act(() => {
    pins.toggle('new-b')
  })
  expect([...saved]).toEqual([
    ['podchat.pinnedBotIds.v1.a', '["late-a","pin-a"]'],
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

it('reports a delayed chat creation error on the same host after navigation', async () => {
  const pending = deferred<string>()
  const facade = { ...createMockPodChat(), startThread: () => pending.promise }
  let createThread: ((botId: string) => Promise<void>) | undefined
  let lastError: string | null = null
  function Screen({ screen }: { screen: string }) {
    const { toast, showToast } = usePodToast()
    lastError = toast
    createThread = usePodThreadCreation({
      facade,
      selectedBotId: 'notes',
      hasBot: () => true,
      screen,
      reloadThreads: ignore,
      showToast,
      onCreated: ignore
    }).newThread
    return null
  }
  act(() => {
    tree = create(<Screen screen="chat" />)
  })
  let result: Promise<void> | undefined
  act(() => {
    result = createThread?.('notes')
  })
  act(() => tree?.update(<Screen screen="search" />))
  await act(async () => {
    pending.reject(new Error('作成に失敗しました'))
    await result
  })
  expect(lastError).toBe('新しいチャットを作れませんでした')
})

function mountChat(
  facade: PodChatFacade,
  attach: {
    pickImages?: (room: number) => Promise<PodPickedImages>
    showToast?: (message: string) => void
  } = {}
) {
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
      pickImages: attach.pickImages,
      showToast: attach.showToast ?? ignore,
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
  expect(mounted.current.actions.answers.get(prompt.id)?.phase).toBe('rejected')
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

const SWITCHED = 'RPC interrupted by connection migration'

/** A host link the test moves: reconnecting, switching paths, a replacement session. */
function hostLink() {
  let link: PodHostLink = { hostId: 'h', name: 'desk', path: 'relay', state: 'connected', epoch: 1 }
  const listeners = new Set<() => void>()
  return {
    getHost: () => link,
    subscribeHost: (listener: () => void) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    move(next: Partial<PodHostLink>) {
      link = { ...link, ...next }
      listeners.forEach((listener) => listener())
    }
  }
}

const listedBot: PodBot = {
  id: 'b1',
  name: 'Release',
  homeChatId: 'home-1',
  needsYou: 0,
  working: false,
  paused: false,
  preview: null,
  lastActiveAt: null,
  avatarColor: null,
  workspaceId: null,
  createdAt: null
}

/** Each listBots call waits on its own deferred; `signals` keeps what the hook passed. */
function botLists() {
  const reads: Array<ReturnType<typeof deferred<PodBot[]>>> = []
  const signals: Array<AbortSignal | undefined> = []
  return {
    reads,
    signals,
    listBots: (signal?: AbortSignal) => {
      const read = deferred<PodBot[]>()
      reads.push(read)
      signals.push(signal)
      return read.promise
    }
  }
}

function mountBots(facade: PodChatFacade) {
  let current!: ReturnType<typeof usePodBots>
  function Screen() {
    current = usePodBots(facade)
    return null
  }
  act(() => {
    tree = create(<Screen />)
  })
  return {
    get current() {
      return current
    }
  }
}

it('stays loading while the list repeats, shows the failure only after, and reads again when the link switches', async () => {
  const link = hostLink()
  const lists = botLists()
  const bots = mountBots({ ...createMockPodChat(), ...link, listBots: lists.listBots })
  expect(bots.current).toMatchObject({ bots: [], loading: true, error: null })
  await act(async () => lists.reads[0]?.reject(new PodReadError(POD_SWITCH_INTERRUPTED, SWITCHED)))
  expect(bots.current).toMatchObject({
    bots: [],
    loading: false,
    error: { reason: POD_SWITCH_INTERRUPTED, detail: SWITCHED }
  })
  // A state repeat on the same connection is not a switch.
  act(() => link.move({}))
  expect(lists.reads).toHaveLength(1)
  // Relay to Direct while connected: the list reads again on its own.
  act(() => link.move({ path: 'direct', epoch: 2 }))
  expect(lists.reads).toHaveLength(2)
  expect(bots.current).toMatchObject({ loading: true, error: null })
  await act(async () => lists.reads[1]?.resolve([listedBot]))
  expect(bots.current).toMatchObject({ bots: [listedBot], loading: false, error: null })
})

it('reads again on reconnecting, and keeps the list it has when a later read fails', async () => {
  const link = hostLink()
  const lists = botLists()
  const bots = mountBots({ ...createMockPodChat(), ...link, listBots: lists.listBots })
  await act(async () => lists.reads[0]?.resolve([listedBot]))
  act(() => link.move({ state: 'connecting' }))
  expect(lists.reads).toHaveLength(1)
  act(() => link.move({ state: 'connected' }))
  expect(lists.reads).toHaveLength(2)
  await act(async () => lists.reads[1]?.reject(new PodReadError(POD_SWITCH_INTERRUPTED, SWITCHED)))
  expect(bots.current.bots).toEqual([listedBot])
  expect(bots.current.error?.reason).toBe(POD_SWITCH_INTERRUPTED)
  // A quiet read keeps the failure over the list until it answers.
  act(() => bots.current.reload())
  expect(bots.current.error?.reason).toBe(POD_SWITCH_INTERRUPTED)
  await act(async () => lists.reads[2]?.resolve([listedBot]))
  expect(bots.current).toMatchObject({ bots: [listedBot], error: null })
})

it('retries by hand after the repeats ran out, and a pull shows its spinner until the list answers', async () => {
  const lists = botLists()
  const bots = mountBots({ ...createMockPodChat(), listBots: lists.listBots })
  await act(async () => lists.reads[0]?.reject(new Error(SWITCHED)))
  expect(bots.current.error).toEqual({ reason: null, detail: SWITCHED })
  act(() => bots.current.retry())
  expect(bots.current).toMatchObject({ loading: true, refreshing: false, error: null, bots: [] })
  await act(async () => lists.reads[1]?.resolve([listedBot]))
  expect(bots.current).toMatchObject({ bots: [listedBot], error: null })
  act(() => bots.current.refresh())
  expect(bots.current.refreshing).toBe(true)
  await act(async () => lists.reads[2]?.resolve([listedBot]))
  expect(bots.current.refreshing).toBe(false)
})

it('keeps a deleted origin out of both cached and delayed lists across bot ids and read failures', async () => {
  const lists = botLists()
  const bots = mountBots({ ...createMockPodChat(), listBots: lists.listBots })
  const first = {
    ...listedBot,
    chatIds: { open: ['home-1', 'removed'], past: ['old', 'removed'] },
    chatCount: 2
  }
  const second = { ...first, id: 'b2' }
  const pruned = { ...first, chatIds: { open: ['home-1'], past: ['old'] }, chatCount: 1 }
  await act(async () => lists.reads[0]?.resolve([first, second]))
  act(() => bots.current.reload())
  act(() => bots.current.forgetThread('b1', 'removed'))
  expect(lists.signals[1]?.aborted).toBe(true)
  expect(bots.current.bots).toEqual([pruned, second])
  await act(async () => lists.reads[1]?.resolve([first, second]))
  await act(async () => lists.reads[2]?.reject(new Error('read failed')))
  expect(bots.current.bots).toEqual([pruned, second])
  act(() => bots.current.retry())
  await act(async () => lists.reads[3]?.resolve([first, second]))
  expect(bots.current.bots).toEqual([pruned, second])
})

it('stops an older list read when a newer one starts and when the screen unmounts', async () => {
  const lists = botLists()
  const bots = mountBots({ ...createMockPodChat(), listBots: lists.listBots })
  act(() => bots.current.retry())
  expect(lists.signals[0]?.aborted).toBe(true)
  // The older read answering late changes nothing.
  await act(async () => lists.reads[0]?.resolve([listedBot]))
  expect(bots.current).toMatchObject({ bots: [], loading: true })
  act(() => tree?.unmount())
  tree = undefined
  expect(lists.signals[1]?.aborted).toBe(true)
})

it.each([false, true])('coalesces bot reloads while a list is running (pull: %s)', async (pull) => {
  const lists = botLists()
  const bots = mountBots({ ...createMockPodChat(), listBots: lists.listBots })
  const readIndex = pull ? 1 : 0
  if (pull) {
    await act(async () => lists.reads[0]?.resolve([]))
    act(() => bots.current.refresh())
  }
  act(() => {
    bots.current.reload()
    bots.current.reload()
  })
  expect(lists.reads).toHaveLength(readIndex + 1)
  expect(lists.signals[readIndex]?.aborted).toBe(false)
  expect(bots.current.refreshing).toBe(pull)
  await act(async () => lists.reads[readIndex]?.resolve([listedBot]))
  expect(bots.current.bots).toEqual([listedBot])
  expect(bots.current.refreshing).toBe(false)
  expect(lists.reads).toHaveLength(readIndex + 2)
  await act(async () => lists.reads[readIndex + 1]?.resolve([listedBot]))
  expect(lists.reads).toHaveLength(readIndex + 2)
})

it('coalesces item reloads until the current chat item list settles', async () => {
  const reads: Array<ReturnType<typeof deferred<[]>>> = []
  const signals: Array<AbortSignal | undefined> = []
  const mounted = mountChat({
    ...createMockPodChat(),
    listItemAsks: (_, __, signal) => {
      const read = deferred<[]>()
      reads.push(read)
      signals.push(signal)
      return read.promise
    },
    openTranscript: () => ignore
  })
  await mounted.select('b1', 'home-1')
  act(() => {
    mounted.current.items.reload()
    mounted.current.items.reload()
  })
  expect(reads).toHaveLength(1)
  expect(signals[0]?.aborted).toBe(false)
  await act(async () => reads[0]?.resolve([]))
  expect(reads).toHaveLength(2)
  await act(async () => reads[1]?.resolve([]))
  expect(reads).toHaveLength(2)
})

it('leaves the initial retry wait alone until the conversation changes', async () => {
  vi.useFakeTimers()
  const attempt = vi
    .fn<() => Promise<PodBot[]>>()
    .mockRejectedValueOnce(new Error(SWITCHED))
    .mockResolvedValue([listedBot])
  const listBots = vi.fn((signal?: AbortSignal) =>
    podRetryRead(attempt, { retryable: () => true, delaysMs: [2500], signal })
  )
  const facade = { ...createMockPodChat(), listBots }
  function Screen({ transcript }: { transcript: PodTranscript | null }) {
    const { reload } = usePodBots(facade)
    usePodConversationReload(transcript, 'home-1', reload)
    return null
  }
  act(() => {
    tree = create(<Screen transcript={null} />)
  })
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2499)
  })
  expect(listBots).toHaveBeenCalledTimes(1)
  expect(attempt).toHaveBeenCalledTimes(1)
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1)
  })
  expect(attempt).toHaveBeenCalledTimes(2)
  expect(listBots).toHaveBeenCalledTimes(1)
  act(() =>
    tree?.update(
      <Screen
        transcript={{ chatId: 'home-1', fence: 1, messages: [], replying: true, ended: false }}
      />
    )
  )
  await act(async () => {
    await vi.advanceTimersByTimeAsync(400)
  })
  expect(listBots).toHaveBeenCalledTimes(2)
})

it('cancels visual reads on close, replacement and unmount, and ignores a late read for the same visual', async () => {
  const old = deferred<PodVisualRead>()
  const reopened = deferred<PodVisualRead>()
  const replacement = deferred<PodVisualRead>()
  const signals: AbortSignal[] = []
  const reads = [old, reopened, replacement]
  const facade = {
    ...createMockPodChat(),
    readVisual: (_chat: string, _file: string, signal?: AbortSignal) => {
      signals.push(signal!)
      return reads[signals.length - 1]!.promise
    }
  }
  const visual: PodVisualMessage = {
    kind: 'visual',
    id: 'v1',
    file: 'cost.html',
    title: null,
    at: null
  }
  let current!: ReturnType<typeof usePodChatSheet>
  function Screen() {
    current = usePodChatSheet(facade)
    return null
  }
  act(() => {
    tree = create(<Screen />)
  })
  act(() => current.openVisual('home-1', visual))
  act(() => current.setSheet(null))
  expect(signals[0]?.aborted).toBe(true)
  act(() => current.openVisual('home-1', visual))
  await act(async () => reopened.resolve({ kind: 'ready', html: 'new' }))
  await act(async () => old.resolve({ kind: 'ready', html: 'old' }))
  expect(current.sheet).toMatchObject({ kind: 'visual', read: { html: 'new' } })
  act(() => current.openVisual('home-1', { ...visual, id: 'v2', file: 'other.html' }))
  expect(signals[1]?.aborted).toBe(true)
  act(() => tree?.unmount())
  tree = undefined
  expect(signals[2]?.aborted).toBe(true)
})

it("stops a bot's thread and item reads when the scope moves, and reads them again when the link switches", async () => {
  const link = hostLink()
  const threadSignals: Array<[string, AbortSignal | undefined]> = []
  const itemSignals: Array<[string | null, AbortSignal | undefined]> = []
  const mounted = mountChat({
    ...createMockPodChat(),
    ...link,
    listThreads: (bot, signal) => {
      threadSignals.push([bot, signal])
      return new Promise<PodThread[]>(() => {})
    },
    listItemAsks: (_, chat, signal) => {
      itemSignals.push([chat, signal])
      return new Promise(() => {})
    },
    openTranscript: () => ignore
  })
  await mounted.select('a', 'chat-a')
  await mounted.select('b', 'chat-b')
  expect(threadSignals.map(([bot, signal]) => [bot, signal?.aborted])).toEqual([
    ['a', true],
    ['b', false]
  ])
  expect(itemSignals.map(([chat, signal]) => [chat, signal?.aborted])).toEqual([
    ['chat-a', true],
    ['chat-b', false]
  ])
  act(() => link.move({ epoch: 2 }))
  expect(threadSignals.map(([bot, signal]) => [bot, signal?.aborted])).toEqual([
    ['a', true],
    ['b', true],
    ['b', false]
  ])
  expect(itemSignals.at(-1)?.[0]).toBe('chat-b')
  expect(itemSignals).toHaveLength(3)
})

it('reopens only a chat whose stream failed when the link comes back', async () => {
  const link = hostLink()
  const opened: Array<{ chat: string; fail: (message: string) => void }> = []
  const mounted = mountChat({
    ...createMockPodChat(),
    ...link,
    listThreads: async () => [],
    listItemAsks: async () => [],
    openTranscript: (chat, _, onError) => {
      opened.push({ chat, fail: onError })
      return ignore
    }
  })
  await mounted.select('a', 'chat-a')
  act(() => link.move({ epoch: 2 }))
  expect(opened).toHaveLength(1)
  act(() => opened[0]?.fail('会話を読めませんでした'))
  expect(mounted.current.transcript.error).toBe('会話を読めませんでした')
  act(() => link.move({ epoch: 3 }))
  expect(opened.map((each) => each.chat)).toEqual(['chat-a', 'chat-a'])
})

const picture = (id: string): PodImageDraft => ({
  id,
  name: 'image.png',
  base64: 'iVBORw0KGgo=',
  previewUri: null
})

it('blocks sending only in the chat picking images and returns the images to that chat', async () => {
  const picking = deferred<PodPickedImages>()
  const rooms: number[] = []
  const uploaded: string[] = []
  const sent: { text: string; imagePaths: readonly string[] }[] = []
  const mounted = mountChat(
    {
      ...createMockPodChat({ streamDelayMs: 0 }),
      uploadImage: async (_, image) => {
        uploaded.push(image.name)
        return `/host/${image.name}`
      },
      send: async (_, message) => {
        sent.push(message)
        return { status: 'accepted' }
      }
    },
    {
      pickImages: (room) => {
        rooms.push(room)
        return picking.promise
      }
    }
  )
  await mounted.select('notes', 'notes:home')
  let attached!: Promise<void>
  act(() => {
    attached = mounted.current.actions.attach()
  })
  expect(mounted.current.actions.picker).toBe('attaching')
  act(() => mounted.current.actions.setDraftText('写真を確認して'))
  await act(async () => mounted.current.actions.send())
  expect(sent).toEqual([])
  await mounted.select('budget', 'budget:home')
  expect(mounted.current.actions.picker).toBe('other-chat')
  await act(async () => mounted.current.actions.attach())
  expect(rooms).toEqual([POD_IMAGE_MAX_COUNT])
  act(() => mounted.current.actions.setDraftText('予算を確認して'))
  await act(async () => mounted.current.actions.send())
  expect(sent).toEqual([{ text: '予算を確認して', imagePaths: [] }])
  await act(async () => {
    picking.resolve({ images: [picture('p1'), picture('p2')] })
    await attached
  })
  expect(mounted.current.actions.picker).toBe('idle')
  expect(mounted.current.actions.draft.images).toEqual([])
  await mounted.select('notes', 'notes:home')
  expect(mounted.current.actions.draft.images.map((image) => image.id)).toEqual(['p1', 'p2'])

  await act(async () => mounted.current.actions.send())
  expect(uploaded).toEqual(['image.png', 'image.png'])
  expect(sent).toEqual([
    { text: '予算を確認して', imagePaths: [] },
    { text: '写真を確認して', imagePaths: ['/host/image.png', '/host/image.png'] }
  ])
  expect(mounted.current.actions.draft.images).toEqual([])
})

it('keeps the pictures read before a failure and says what stopped the rest', async () => {
  const toasts: string[] = []
  const mounted = mountChat(createMockPodChat({ streamDelayMs: 0 }), {
    pickImages: async () => ({
      images: [picture('p1')],
      failure: '画像が大きすぎて添付できません（1 枚 18 MB まで）'
    }),
    showToast: (message) => toasts.push(message)
  })
  await mounted.select('notes', 'notes:home')
  await act(async () => mounted.current.actions.attach())
  expect(mounted.current.actions.draft.images.map((image) => image.id)).toEqual(['p1'])
  expect(toasts).toEqual(['画像が大きすぎて添付できません（1 枚 18 MB まで）'])
})

it('says why in words when the picker itself fails, and stops reading', async () => {
  const toasts: string[] = []
  const mounted = mountChat(createMockPodChat({ streamDelayMs: 0 }), {
    pickImages: async () => {
      throw new Error("Property 'Image' doesn't exist")
    },
    showToast: (message) => toasts.push(message)
  })
  await mounted.select('notes', 'notes:home')
  await act(async () => mounted.current.actions.attach())
  expect(toasts).toEqual(["画像を読み込めませんでした（Property 'Image' doesn't exist）"])
  expect(mounted.current.actions.picker).toBe('idle')
  expect(mounted.current.actions.draft.images).toEqual([])
})

it('takes no more pictures than one message holds', async () => {
  const toasts: string[] = []
  const rooms: number[] = []
  const many = Array.from({ length: POD_IMAGE_MAX_COUNT + 2 }, (_, index) => picture(`p${index}`))
  const mounted = mountChat(createMockPodChat({ streamDelayMs: 0 }), {
    pickImages: async (room) => {
      rooms.push(room)
      return { images: many }
    },
    showToast: (message) => toasts.push(message)
  })
  await mounted.select('notes', 'notes:home')
  await act(async () => mounted.current.actions.attach())
  expect(mounted.current.actions.draft.images).toHaveLength(POD_IMAGE_MAX_COUNT)
  expect(toasts).toEqual([`1 通に添付できる画像は ${POD_IMAGE_MAX_COUNT} 枚までです`])
  // A full draft opens no picker at all.
  await act(async () => mounted.current.actions.attach())
  expect(rooms).toEqual([POD_IMAGE_MAX_COUNT])
  expect(toasts).toHaveLength(2)
})

it('says a failed upload in words and keeps the message to send again', async () => {
  const toasts: string[] = []
  const mounted = mountChat(
    {
      ...createMockPodChat({ streamDelayMs: 0 }),
      uploadImage: async () => {
        throw new Error('Chat attachments are not available on this host')
      }
    },
    {
      pickImages: async () => ({ images: [picture('p1')] }),
      showToast: (message) => toasts.push(message)
    }
  )
  await mounted.select('notes', 'notes:home')
  await act(async () => mounted.current.actions.attach())
  await act(async () => mounted.current.actions.send())
  expect(toasts).toEqual([
    '画像を送信できませんでした（Chat attachments are not available on this host）'
  ])
  // Nothing was lost: the picture is back in the draft.
  expect(mounted.current.actions.draft.images.map((image) => image.id)).toEqual(['p1'])
})

it('reuses committed uploads after later failures and replaces only an expired path', async () => {
  const uploads: string[] = []
  const sends: Array<{ imagePaths: readonly string[]; operationId?: string }> = []
  const mounted = mountChat(
    {
      ...createMockPodChat({ streamDelayMs: 0 }),
      newSendOperationId: () => `operation-${sends.length}`,
      uploadImage: async (_, image) => {
        uploads.push(image.name)
        if (uploads.length === 2) {
          throw new Error('disconnected')
        }
        return `/host/${uploads.length}.png`
      },
      send: async (_, message) => {
        sends.push(message)
        if (sends.length === 1) {
          return { status: 'rejected', message: 'expired', expiredImagePaths: ['/host/1.png'] }
        }
        return sends.length === 2 ? { status: 'unknown' } : { status: 'accepted' }
      }
    },
    {
      pickImages: async () => ({
        images: [
          { ...picture('p1'), name: 'first.png' },
          { ...picture('p2'), name: 'second.png' }
        ]
      })
    }
  )
  await mounted.select('notes', 'notes:home')
  await act(async () => mounted.current.actions.attach())
  await act(async () => mounted.current.actions.send())
  await act(async () => mounted.current.actions.send())
  await act(async () => mounted.current.actions.send())
  await act(async () => mounted.current.actions.retryFailed())
  expect(uploads).toEqual(['first.png', 'second.png', 'second.png', 'first.png'])
  expect(sends.map((message) => message.imagePaths)).toEqual([
    ['/host/1.png', '/host/3.png'],
    ['/host/4.png', '/host/3.png'],
    ['/host/4.png', '/host/3.png']
  ])
  expect(sends.map((message) => message.operationId)).toEqual([
    'operation-0',
    'operation-1',
    'operation-1'
  ])
})
