import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, it } from 'vitest'
import { createMockPodChat } from '../adapters/mock-pod-chat'
import type { PodChatFacade } from '../core/pod-chat-facade'
import type { PodBot, PodThread } from '../core/pod-chat-model'
import { usePodBots } from './use-pod-bots'
import { usePodChatThreads } from './use-pod-chat-threads'
import { podBotWithThreads } from '../core/pod-bot-activity'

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

const bot = (id: string, extra: Partial<PodBot> = {}): PodBot => ({
  id,
  name: id,
  homeChatId: `${id}:home`,
  needsYou: 0,
  working: false,
  paused: false,
  preview: null,
  lastActiveAt: 1,
  avatarColor: null,
  workspaceId: null,
  createdAt: null,
  ...extra
})

const chat = (chatId: string, extra: Partial<PodThread> = {}): PodThread => ({
  chatId,
  itemsChatId: chatId,
  title: chatId,
  home: false,
  live: 'idle',
  lastActiveAt: 1,
  preview: null,
  closed: false,
  origin: 'side',
  tab: false,
  ...extra
})

const working = (chatId: string, count: number): PodThread =>
  chat(chatId, {
    running: Array.from({ length: count }, (_, index) => ({
      key: `${chatId}-${index}`,
      title: `${chatId} task ${index}`,
      state: 'running' as const,
      startedAt: 10 + index
    })),
    runningTotal: count
  })

/** A host whose list and chat reads wait until the test answers them. */
function slowHost() {
  const lists: ReturnType<typeof deferred<PodBot[]>>[] = []
  const trees: {
    botId: string
    read: ReturnType<typeof deferred<PodThread[]>>
    signal: AbortSignal | undefined
  }[] = []
  const facade: PodChatFacade = {
    ...createMockPodChat(),
    listBots: () => {
      const read = deferred<PodBot[]>()
      lists.push(read)
      return read.promise
    },
    listThreads: (botId, signal) => {
      const read = deferred<PodThread[]>()
      trees.push({ botId, read, signal })
      return read.promise
    }
  }
  return { facade, lists, trees }
}

function mount(facade: PodChatFacade) {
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

const counts = (each: PodBot | undefined) => [each?.runningWorkerCount, each?.unsettledWorkerCount]

it("reads one bot's chats again, and a slower whole-list read never paints over it", async () => {
  const host = slowHost()
  const bots = mount(host.facade)
  await act(async () => host.lists[0]?.resolve([bot('b1'), bot('b2')]))
  // A list read starts, then a notice reads b1 alone, which answers first with its worker out.
  act(() => bots.current.reload())
  act(() => bots.current.refreshBots(['b1']))
  expect(host.trees.map((each) => each.botId)).toEqual(['b1'])
  await act(async () =>
    host.trees[0]?.read.resolve([chat('b1:home', { home: true }), working('side', 2)])
  )
  expect(counts(bots.current.bots[0])).toEqual([2, 2])
  expect(bots.current.bots[0]?.chatIds?.open).toEqual(['b1:home', 'side'])
  // The list read began before: its b1 (no workers yet) gives way, its b2 is taken.
  await act(async () =>
    host.lists[1]?.resolve([
      podBotWithThreads(bot('b1', { needsYou: 3 }), [], true),
      podBotWithThreads(bot('b2'), [working('other', 1)], true)
    ])
  )
  expect(counts(bots.current.bots[0])).toEqual([2, 2])
  expect(bots.current.bots[0]?.needsYou).toBe(3)
  expect(counts(bots.current.bots[1])).toEqual([1, 1])
})

it('reads a bot once at a time, once more after for notices meanwhile', async () => {
  const host = slowHost()
  const bots = mount(host.facade)
  await act(async () => host.lists[0]?.resolve([bot('b1')]))
  act(() => {
    bots.current.refreshBots(['b1'])
    bots.current.refreshBots(['b1'])
    bots.current.refreshBots(['b1'])
  })
  expect(host.trees).toHaveLength(1)
  await act(async () => host.trees[0]?.read.resolve([working('side', 1)]))
  expect(host.trees).toHaveLength(2)
  await act(async () => host.trees[1]?.read.resolve([chat('side')]))
  // The worker settled: the later read shows it gone.
  expect(counts(bots.current.bots[0])).toEqual([0, 0])
  expect(host.trees).toHaveLength(2)
})

it('reads the whole list for a bot it has not listed yet', async () => {
  const host = slowHost()
  const bots = mount(host.facade)
  await act(async () => host.lists[0]?.resolve([bot('b1')]))
  act(() => bots.current.refreshBots(['new-bot']))
  expect(host.lists).toHaveLength(2)
  expect(host.trees).toHaveLength(0)
})

it("leaves a chat deleted here out of the bot's workers", async () => {
  const host = slowHost()
  const bots = mount(host.facade)
  await act(async () => host.lists[0]?.resolve([bot('b1')]))
  act(() => bots.current.refreshBots(['b1']))
  await act(async () => host.trees[0]?.read.resolve([working('kept', 1), working('gone', 2)]))
  expect(counts(bots.current.bots[0])).toEqual([3, 3])
  act(() => bots.current.forgetThread('b1', 'gone'))
  expect(counts(bots.current.bots[0])).toEqual([1, 1])
  // A read that still lists it (made before the delete settled) doesn't count it again.
  act(() => bots.current.refreshBots(['b1']))
  await act(async () => host.trees[1]?.read.resolve([working('kept', 1), working('gone', 2)]))
  expect(counts(bots.current.bots[0])).toEqual([1, 1])
})

it('stops a bot read once the list leaves the screen, and reads nothing after', async () => {
  const host = slowHost()
  const bots = mount(host.facade)
  await act(async () => host.lists[0]?.resolve([bot('b1')]))
  act(() => bots.current.refreshBots(['b1']))
  const { refreshBots } = bots.current
  expect(host.trees[0]?.signal?.aborted).toBe(false)
  act(() => tree?.unmount())
  tree = undefined
  expect(host.trees[0]?.signal?.aborted).toBe(true)
  await act(async () => host.trees[0]?.read.resolve([working('side', 4)]))
  act(() => refreshBots(['b1']))
  expect(host.trees).toHaveLength(1)
})

it('keeps a selected tree after switching bots and after an individual tree fails during a list read', async () => {
  const host = slowHost()
  const other = slowHost()
  let current!: ReturnType<typeof usePodBots>
  function Screen({ facade, selected }: { facade: PodChatFacade; selected: string }) {
    current = usePodBots(facade)
    usePodChatThreads(
      facade,
      current.bots.find((each) => each.id === selected) ?? null,
      current.readThreads
    )
    return null
  }
  act(() => {
    tree = create(<Screen facade={host.facade} selected="b1" />)
  })
  await act(async () => host.lists[0]?.resolve([bot('b1'), bot('b2')]))
  await act(async () =>
    host.trees[0]?.read.resolve([
      chat('b1:home', { home: true, live: 'replying' }),
      working('side', 2)
    ])
  )
  act(() => tree?.update(<Screen facade={host.facade} selected="b2" />))
  expect(current.bots[0]).toMatchObject({
    chatCount: 2,
    working: true,
    runningWorkerCount: 2,
    unsettledWorkerCount: 2
  })
  act(() => current.reload())
  await act(async () => host.lists[1]?.resolve([bot('b1', { needsYou: 3 }), bot('b2')]))
  expect(current.bots[0]).toMatchObject({
    needsYou: 3,
    chatCount: 2,
    working: true,
    runningWorkerCount: 2
  })
  expect(current.threadsByBot.get('b1')?.threads?.map((thread) => thread.chatId)).toEqual([
    'b1:home',
    'side'
  ])
  act(() => tree?.update(<Screen facade={other.facade} selected="b2" />))
  await act(async () => other.lists[0]?.resolve([bot('b1'), bot('b2')]))
  expect(current.bots[0]).toMatchObject({ working: false })
  expect(current.bots[0]?.runningWorkerCount).toBeUndefined()
  expect(current.threadsByBot.has('b1')).toBe(false)
})

it('leaves loading on a connection timeout and recovers on link renewal without a tap', async () => {
  const mock = createMockPodChat({ conn: 'timeout' })
  const bots = mount(mock)
  await act(async () => {})
  expect(bots.current).toMatchObject({
    loading: false,
    refreshing: false,
    error: { detail: 'Timed out while connecting' }
  })
  await act(async () => mock.reconnect?.())
  expect(bots.current).toMatchObject({ loading: false, error: null })
  expect(bots.current.bots.length).toBeGreaterThan(0)
})

it.each(['connecting', 'reconnecting', 'disconnected', 'auth-failed', 'connected'])(
  'only nudges a missing link before each manual read while %s',
  (conn) => {
    const mock = createMockPodChat({ conn })
    const order: string[] = []
    const pending = deferred<PodBot[]>()
    const bots = mount({
      ...mock,
      reconnect: () => order.push('reconnect'),
      listBots: () => {
        order.push('read')
        return pending.promise
      }
    })
    expect(order).toEqual(['read'])
    for (const action of ['refresh', 'retry'] as const) {
      order.length = 0
      act(() => bots.current[action]())
      expect(order).toEqual(conn === 'connected' ? ['read'] : ['reconnect', 'read'])
    }
  }
)
