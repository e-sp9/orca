import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import { POD_PINNED_MAX } from '../core/pod-bot-list'
import type { PodBotsRead } from './use-pod-bots'
import { podGroupOf } from '../core/pod-bot-groups'
import type { PodBot } from '../core/pod-chat-model'
import { podReadFailure } from '../core/pod-read-recovery'
import { podBotThemeColor, POD_BOT_THEME_NEUTRAL } from '../core/pod-bot-theme'
import { resetPodHostPicturesMemory } from '../core/pod-host-pictures'
import { CLEAR, TEAL, testPngUri } from '../core/pod-png.test-fixture'
import { usePodAvatars, podAsyncAvatarStore } from './use-pod-avatars'
import { podAsyncGroupStore, usePodGroups } from './use-pod-groups'
import { usePodOrganize, type PodOrganizeOptions } from './use-pod-organize'

const storage = vi.hoisted(() => ({
  getItem: vi.fn<(key: string) => Promise<string | null>>(),
  setItem: vi.fn<(key: string, value: string) => Promise<void>>()
}))
vi.mock('@react-native-async-storage/async-storage', () => ({ default: storage }))

const AVATARS = 'podchat.botAvatars.v1.host'
const GROUPS = 'podchat.botGroups.v1.host'
/** A host that reads no desktop pictures: these tests are about how the person arranges bots. */
const NO_PICTURES = { source: 'rpc' as const }
let tree: ReactTestRenderer | undefined

afterEach(() => {
  act(() => tree?.unmount())
  tree = undefined
  vi.resetAllMocks()
  resetPodHostPicturesMemory()
})

function bot(id: string, extra: Partial<PodBot> = {}): PodBot {
  return {
    id,
    name: id,
    homeChatId: `${id}:home`,
    needsYou: 0,
    working: false,
    paused: false,
    preview: null,
    lastActiveAt: null,
    avatarColor: null,
    workspaceId: null,
    createdAt: null,
    ...extra
  }
}

function delayNextLoad() {
  const load = Promise.withResolvers<string | null>()
  storage.getItem.mockReturnValueOnce(load.promise)
  return {
    finish: (value: unknown) => act(async () => load.resolve(JSON.stringify(value))),
    fail: () => act(async () => load.reject(new Error('read failed')))
  }
}

function mount<T>(useValue: (hostId: string) => T, hostId = 'host') {
  let value!: T
  function Screen({ host }: { host: string }) {
    value = useValue(host)
    return null
  }
  act(() => {
    tree = create(<Screen host={hostId} />)
  })
  return {
    get current() {
      return value
    },
    switchHost: (next: string) => act(() => tree?.update(<Screen host={next} />))
  }
}

const stores = {
  avatars: new Map<string, ReturnType<typeof podAsyncAvatarStore>>(),
  groups: new Map<string, ReturnType<typeof podAsyncGroupStore>>()
}
function avatarStore(hostId: string) {
  const store = stores.avatars.get(hostId) ?? podAsyncAvatarStore(hostId)
  stores.avatars.set(hostId, store)
  return store
}
function groupStore(hostId: string) {
  const store = stores.groups.get(hostId) ?? podAsyncGroupStore(hostId)
  stores.groups.set(hostId, store)
  return store
}

it('keeps saved avatars when a bot is dressed before the read completes', async () => {
  const load = delayNextLoad()
  const avatars = mount((hostId) => usePodAvatars(avatarStore(hostId)))

  act(() => avatars.current.setAvatar('ops', { shape: 'orbit' }))
  act(() => avatars.current.setAvatar('ops', { color: '#EC4899' }))
  expect(avatars.current.choices.get('ops')).toEqual({ shape: 'orbit', color: '#EC4899' })
  expect(storage.setItem).not.toHaveBeenCalled()

  await load.finish({ release: { shape: 'capsule' }, ops: { shape: 'prism', color: '#22B573' } })
  expect([...avatars.current.choices]).toEqual([
    ['release', { shape: 'capsule' }],
    ['ops', { shape: 'orbit', color: '#EC4899' }]
  ])
  expect(storage.setItem.mock.calls).toEqual([
    [AVATARS, '{"release":{"shape":"capsule"},"ops":{"shape":"orbit","color":"#EC4899"}}']
  ])

  // Back to the default: the bot's entry goes, the other bot's stays.
  act(() => avatars.current.setAvatar('ops', null))
  const { calls } = storage.setItem.mock
  expect(calls[calls.length - 1]).toEqual([AVATARS, '{"release":{"shape":"capsule"}}'])
})

it('never writes avatars over storage it could not read', async () => {
  const load = delayNextLoad()
  const avatars = mount((hostId) => usePodAvatars(avatarStore(hostId)))
  act(() => avatars.current.setAvatar('ops', { shape: 'orbit' }))
  await load.fail()
  act(() => avatars.current.setAvatar('ops', { shape: 'spark' }))

  expect(avatars.current.choices.get('ops')).toEqual({ shape: 'spark' })
  expect(storage.setItem).not.toHaveBeenCalled()
})

it('keeps each host’s avatars apart, also for a change still waiting on its read', async () => {
  const first = delayNextLoad()
  const second = delayNextLoad()
  const avatars = mount((hostId) => usePodAvatars(avatarStore(hostId)))
  act(() => avatars.current.setAvatar('ops', { shape: 'orbit' }))
  avatars.switchHost('other')
  expect(avatars.current.choices.size).toBe(0)
  act(() => avatars.current.setAvatar('notes', { shape: 'pebble' }))

  await second.finish({})
  await first.finish({ release: { shape: 'capsule' } })
  expect([...avatars.current.choices]).toEqual([['notes', { shape: 'pebble' }]])
  expect(storage.setItem.mock.calls).toEqual([
    ['podchat.botAvatars.v1.other', '{"notes":{"shape":"pebble"}}'],
    [AVATARS, '{"release":{"shape":"capsule"},"ops":{"shape":"orbit"}}']
  ])
})

it('replays group changes made before the read on top of the saved groups', async () => {
  const load = delayNextLoad()
  const groups = mount((hostId) => usePodGroups(groupStore(hostId)))

  act(() => {
    groups.current.changeGroups({ kind: 'create', id: 'new', name: '新規', botId: 'ops' })
  })
  act(() => {
    groups.current.changeGroups({ kind: 'collapse', sectionId: 'new', collapsed: true })
  })
  expect(groups.current.groups.groups).toEqual([{ id: 'new', name: '新規' }])
  expect(storage.setItem).not.toHaveBeenCalled()

  await load.finish({
    groups: [{ id: 'work', name: '仕事' }],
    memberOf: { release: 'work', ops: 'work' },
    collapsed: []
  })
  expect(groups.current.groups.groups).toEqual([
    { id: 'work', name: '仕事' },
    { id: 'new', name: '新規' }
  ])
  expect(podGroupOf(groups.current.groups, 'release')?.id).toBe('work')
  expect(podGroupOf(groups.current.groups, 'ops')?.id).toBe('new')
  expect(storage.setItem.mock.calls).toEqual([
    [
      GROUPS,
      '{"groups":[{"id":"work","name":"仕事"},{"id":"new","name":"新規"}],' +
        '"memberOf":{"release":"work","ops":"new"},"collapsed":["new"]}'
    ]
  ])

  // An operation that changes nothing (a taken name) writes nothing.
  act(() => {
    groups.current.changeGroups({ kind: 'create', id: 'again', name: '仕事' })
  })
  expect(storage.setItem).toHaveBeenCalledTimes(1)
})

it('never writes groups over storage it could not read', async () => {
  const load = delayNextLoad()
  const groups = mount((hostId) => usePodGroups(groupStore(hostId)))
  act(() => {
    groups.current.changeGroups({ kind: 'create', id: 'a', name: 'A' })
  })
  await load.fail()
  act(() => {
    groups.current.changeGroups({ kind: 'create', id: 'b', name: 'B' })
  })

  expect(groups.current.groups.groups.map((group) => group.name)).toEqual(['A', 'B'])
  expect(storage.setItem).not.toHaveBeenCalled()
})

function mountOrganize(
  bots: PodBot[],
  options: PodOrganizeOptions = {},
  {
    listState = { loaded: true, loading: false, error: null },
    loadPins,
    loadGroups,
    facade = NO_PICTURES
  }: {
    listState?: Pick<PodBotsRead, 'loaded' | 'loading' | 'error'>
    loadPins?: Promise<string | null>
    loadGroups?: Promise<string | null>
    facade?: Parameters<typeof usePodOrganize>[0]['facade']
  } = {}
) {
  const toasts: string[] = []
  storage.getItem.mockImplementation((key) => {
    if (loadPins && key === 'podchat.pinnedBotIds.v1.host') {
      return loadPins
    }
    if (loadGroups && key === GROUPS) {
      return loadGroups
    }
    return Promise.resolve(null)
  })
  storage.setItem.mockResolvedValue()
  const organize = mount((hostId) =>
    usePodOrganize({
      facade,
      host: { hostId },
      botList: { bots, ...listState },
      options,
      showToast: (text) => toasts.push(text)
    })
  )
  return { organize, toasts }
}

it('pins, moves and unpins with a toast, and refuses a pin past the cap', async () => {
  const bots = Array.from({ length: POD_PINNED_MAX + 1 }, (_, index) => bot(`b${index}`))
  const { organize, toasts } = mountOrganize(bots)
  await act(async () => {})
  expect(organize.current.pinned).toEqual([])

  act(() => {
    organize.current.togglePin('b1')
  })
  act(() => {
    organize.current.togglePin('b2')
  })
  act(() => organize.current.movePin('b2', -1))
  expect(organize.current.pinned.map((each) => each.id)).toEqual(['b2', 'b1'])
  act(() => {
    organize.current.togglePin('b1')
  })
  expect(organize.current.pinnedIds).toEqual(['b2'])
  expect(toasts).toEqual(['ピン留めしました', 'ピン留めしました', 'ピン留めを外しました'])

  for (const each of [...bots.slice(3, POD_PINNED_MAX), ...bots.slice(0, 2)]) {
    act(() => {
      organize.current.togglePin(each.id)
    })
  }
  expect(organize.current.pinnedIds).toHaveLength(POD_PINNED_MAX)
  act(() => {
    organize.current.togglePin(`b${POD_PINNED_MAX}`)
  })
  expect(organize.current.pinnedIds).toHaveLength(POD_PINNED_MAX)
  expect(toasts[toasts.length - 1]).toBe(`ピン留めは ${POD_PINNED_MAX} 件までです`)
})

it('dresses a bot at once and leaves the others in their own avatars', async () => {
  const bots = [bot('a', { createdAt: 1 }), bot('b', { createdAt: 2 })]
  const { organize, toasts } = mountOrganize(bots)
  await act(async () => {})
  const before = bots.map((each) => organize.current.glyphOf(each))

  act(() => organize.current.setAvatar('a', { shape: 'hexagon', color: '#B9743F' }))
  expect(organize.current.glyphOf(bots[0] ?? bot('a'))).toEqual({
    shape: 'hexagon',
    color: '#B9743F'
  })
  expect(organize.current.glyphOf(bots[1] ?? bot('b'))).toEqual(before[1])
  expect(toasts).toEqual([])

  act(() => organize.current.setAvatar('a', null))
  expect(organize.current.glyphOf(bots[0] ?? bot('a'))).toEqual(before[0])
  expect(toasts).toEqual(['アバターを初期値に戻しました'])
})

it('makes a group with a bot in it, narrows to it, and widens again when it is deleted', async () => {
  const { organize, toasts } = mountOrganize([bot('a'), bot('b')])
  await act(async () => {})

  let madeId: string | null = null
  act(() => {
    madeId = organize.current.createGroup('仕事', 'a')
  })
  const made = organize.current.groups.groups[0]
  expect(made?.name).toBe('仕事')
  expect(madeId).toBe(made?.id)
  expect(podGroupOf(organize.current.groups, 'a')?.id).toBe(made?.id)

  act(() => {
    organize.current.assignGroup('b', made?.id ?? null)
  })
  act(() => {
    organize.current.assignGroup('a', null)
  })
  expect(toasts).toEqual([
    '「仕事」を作って入れました',
    '「仕事」に入れました',
    'セクションから外しました'
  ])
  expect(podGroupOf(organize.current.groups, 'a')).toBeNull()

  act(() => organize.current.setGroupId(made?.id ?? null))
  expect(organize.current.groupId).toBe(made?.id)
  act(() => organize.current.changeGroup({ kind: 'remove', groupId: made?.id ?? '' }))
  expect(organize.current.groupId).toBeNull()
  expect(organize.current.groups.groups).toEqual([])
  expect(podGroupOf(organize.current.groups, 'b')).toBeNull()
})

it('uses the demo host’s own keys, apart from a paired desktop’s', async () => {
  storage.getItem.mockResolvedValue(null)
  storage.setItem.mockResolvedValue()
  const organize = mount(() =>
    usePodOrganize({
      facade: { source: 'mock' },
      host: { hostId: 'host' },
      botList: { bots: [bot('a')], loaded: true, loading: false, error: null },
      options: {},
      showToast: () => {}
    })
  )
  await act(async () => {})
  act(() => {
    organize.current.togglePin('a')
  })
  act(() => organize.current.setAvatar('a', { shape: 'dome' }))
  act(() => {
    organize.current.createGroup('メイン')
  })
  expect(storage.setItem.mock.calls.map(([key]) => key)).toEqual([
    'podchat.demo.pinnedBotIds.v1',
    'podchat.demo.botAvatars.v1',
    'podchat.demo.botGroups.v1'
  ])
})

it('waits for saved pins and groups before accepting a pin or confirming group creation', async () => {
  const pins = Promise.withResolvers<string>()
  const groups = Promise.withResolvers<string>()
  const existing = Array.from({ length: 9 }, (_, index) => bot(`p${index}`))
  const { organize, toasts } = mountOrganize(
    [...existing, bot('new')],
    {},
    {
      loadPins: pins.promise,
      loadGroups: groups.promise
    }
  )

  act(() => {
    expect(organize.current.togglePin('new')).toBe(false)
    expect(organize.current.createGroup('仕事', 'new')).toBeNull()
  })
  expect(toasts).toEqual([])
  expect(storage.setItem).not.toHaveBeenCalled()

  await act(async () => {
    pins.resolve(JSON.stringify(existing.map((each) => each.id)))
    groups.resolve(JSON.stringify({ groups: [{ id: 'work', name: '仕事' }] }))
  })
  act(() => {
    expect(organize.current.togglePin('new')).toBe(false)
    expect(organize.current.createGroup('仕事', 'new')).toBeNull()
  })
  expect(toasts).toEqual(['ピン留めは 9 件までです', '同じ名前のセクションがあります'])
  expect(organize.current.groups.groups).toEqual([{ id: 'work', name: '仕事' }])
  expect(storage.setItem).not.toHaveBeenCalled()
})

it.each([
  { loaded: true, loading: false, error: null },
  { loaded: false, loading: true, error: null },
  { loaded: true, loading: false, error: podReadFailure(new Error('host offline')) }
])(
  'only reclaims deleted pins with a current host list ($loaded, $loading, $error)',
  async (listState) => {
    const deleted = Array.from({ length: 9 }, (_, index) => `deleted${index}`)
    const { organize } = mountOrganize(
      [bot('new')],
      {},
      {
        listState,
        loadPins: Promise.resolve(JSON.stringify(deleted))
      }
    )
    await act(async () => {})

    const accepted = listState.loaded && listState.error === null
    await act(async () => expect(organize.current.togglePin('new')).toBe(accepted))
    expect(organize.current.pinnedIds).toEqual(accepted ? ['new'] : deleted)
    expect(storage.setItem.mock.calls).toEqual(
      accepted ? [['podchat.pinnedBotIds.v1.host', '["new"]']] : []
    )
  }
)

it('moves a pin past intervening pins in other groups', async () => {
  const { organize } = mountOrganize([bot('first'), bot('outside'), bot('second')], {
    initialGroupId: 'work',
    initialPinnedIds: ['first', 'outside', 'second'],
    initialGroups: {
      groups: [{ id: 'work', name: '仕事' }],
      memberOf: new Map([
        ['first', 'work'],
        ['second', 'work']
      ]),
      collapsed: []
    }
  })
  await act(async () => {})
  expect(organize.current.scopedPins.map((each) => each.id)).toEqual(['first', 'second'])
  act(() => organize.current.movePin('second', -1))
  expect(organize.current.pinnedIds).toEqual(['second', 'outside', 'first'])
})

it("draws a bot's desktop picture once read, and lets its theme colour follow it or a pick", async () => {
  const teal = testPngUri({ background: CLEAR, block: TEAL })
  const readBotAvatar = vi.fn(async (botId: string) => (botId === 'pic' ? teal : null))
  const bots = [
    bot('pic', { createdAt: 1, avatar: 'upload:v1' }),
    bot('plain', { createdAt: 2 }),
    bot('mascot', { createdAt: 3, avatar: 'mascot:A1' })
  ]
  const { organize } = mountOrganize(bots, {}, { facade: { source: 'rpc', readBotAvatar } })
  const plainBefore = organize.current.glyphOf(bots[1] ?? bot('plain'))
  await act(async () => {})
  await act(async () => {})

  const glyph = organize.current.glyphOf(bots[0] ?? bot('pic'))
  expect(glyph.picture).toEqual({ uri: teal, tone: 'mid', opaque: false })
  expect(glyph.color).toBe('#0E9F9D')
  expect(podBotThemeColor(glyph.color)).not.toBe(POD_BOT_THEME_NEUTRAL)
  expect(readBotAvatar.mock.calls.map(([botId]) => botId)).toEqual(['pic'])
  // The others keep their shapes; a mascot is drawn as PodChat's own shape.
  expect(organize.current.glyphOf(bots[1] ?? bot('plain'))).toEqual(plainBefore)
  expect(organize.current.glyphOf(bots[2] ?? bot('mascot')).picture).toBeUndefined()

  act(() => organize.current.setAvatar('pic', { color: '#7C5CFC' }))
  expect(organize.current.glyphOf(bots[0] ?? bot('pic'))).toMatchObject({
    color: '#7C5CFC',
    picture: { uri: teal }
  })
  expect(organize.current.autoColorOf(bots[0] ?? bot('pic'))).toBe('#0E9F9D')
  act(() => organize.current.setAvatar('pic', { color: null }))
  expect(organize.current.glyphOf(bots[0] ?? bot('pic')).color).toBe('#0E9F9D')
  expect(organize.current.choices.has('pic')).toBe(false)
})
