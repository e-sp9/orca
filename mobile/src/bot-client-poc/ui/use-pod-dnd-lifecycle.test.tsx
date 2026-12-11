import { Pressable } from 'react-native'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createMockPodChat } from '../adapters/mock-pod-chat'
import { podDemoGroups } from '../adapters/mock-pod-chat-demo-organize'
import { podGlyphFor } from '../core/pod-shapes'
import type { PodTalkDrop } from '../core/pod-talk-dnd'
import { podFrameLoop, podScrollFrame } from './pod-dnd-measure'
import { PodTalkList, type PodTalkListProps } from './PodTalkList'
import { PodTalkListStage } from './PodTalkListStage'
import type { PodView } from './PodOverlay'
import { podScroller } from './pod-scroller'
import { usePodSortable } from './use-pod-sortable'
import { usePodTalkDnd } from './use-pod-talk-dnd'

vi.mock('react-native', async () => {
  const web = await vi.importActual<typeof import('react-native')>('react-native-web')
  return { ...web, Keyboard: { ...web.Keyboard, metrics: () => undefined } }
})
vi.mock('react-native-svg', () => import('../web-preview/react-native-svg-preview-shim'))

const stageIds = ['a', 'b', 'c']
const start = { x: 35, y: 106 }
const end = { x: 235, y: 106 }

let tree: ReactTestRenderer | undefined

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) =>
    setTimeout(() => fn(Date.now()), 16)
  )
  vi.stubGlobal('cancelAnimationFrame', clearTimeout)
})

afterEach(() => {
  act(() => tree?.unmount())
  tree = undefined
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function measured(x: number, y: number, width: number, height: number, delay?: (() => void)[]) {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: The drag boards only read measureInWindow from these test nodes.
  return {
    measureInWindow(callback: (x: number, y: number, width: number, height: number) => void) {
      const respond = () => callback(x, y, width, height)
      if (delay) {
        delay.push(respond)
      } else {
        respond()
      }
    }
  } as PodView
}

function mountTalk(delay?: { source?: (() => void)[]; layout?: (() => void)[] }) {
  const drops: PodTalkDrop[] = []
  let board!: ReturnType<typeof usePodTalkDnd>
  function List({ context, ids }: { context: string; ids: readonly string[] }) {
    board = usePodTalkDnd({
      context,
      enabled: true,
      wide: false,
      pinTotal: ids.length,
      stageIds: ids,
      dockHeight: 50,
      onDrop: (drop) => drops.push(drop)
    })
    return null
  }
  act(() => {
    tree = create(<List context="list" ids={stageIds} />)
  })
  board.refs.pane.current = measured(0, 0, 300, 500)
  board.refs.viewport.current = measured(0, 50, 300, 450, delay?.layout)
  board.refs.stage.current = measured(0, 50, 300, 110)
  stageIds.forEach((id, index) => board.refs.tiles.ref(id)(measured(index * 100, 60, 100, 88)))
  const sensor = board.sensorFor({ kind: 'pin', botId: 'a', groupId: null, sectionId: null }, () =>
    measured(0, 60, 100, 88, delay?.source)
  )
  return {
    get board() {
      return board
    },
    sensor,
    drops,
    change: (context: string, ids = stageIds) =>
      act(() => tree?.update(<List context={context} ids={ids} />))
  }
}

const flushFrames = () =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(500)
  })

it.each(['source', 'layout'] as const)(
  'commits a release once after delayed %s measurement',
  async (phase) => {
    const callbacks: (() => void)[] = []
    const list = mountTalk({ [phase]: callbacks })
    const { sensor, drops } = list
    await act(async () => {
      sensor.onPressIn?.()
      sensor.onDragStart?.(start, 'mouse')
    })
    act(() => {
      sensor.onDrop?.(end)
      sensor.onDrop?.(start)
    })
    expect(list.board.locked).toBe(true)
    expect(drops).toEqual([])
    await act(async () => callbacks.forEach((respond) => respond()))
    await flushFrames()
    expect(drops).toEqual([{ kind: 'place-pin', botId: 'a', index: 2 }])
    expect(list.board.locked).toBe(false)
    expect(list.board.drag).toBeNull()
  }
)

it.each(['terminate', 'unmount', 'overlay'] as const)(
  'discards measurements after %s',
  async (reason) => {
    const source: (() => void)[] = []
    const layout: (() => void)[] = []
    const list = mountTalk({ source, layout })
    await act(async () => {
      list.sensor.onPressIn?.()
      list.sensor.onDragStart?.(start, 'mouse')
      if (reason === 'terminate') {
        list.sensor.onDragCancel?.()
      }
    })
    if (reason === 'unmount') {
      act(() => tree?.unmount())
    }
    if (reason === 'overlay') {
      list.change('overlay')
    }
    expect(vi.getTimerCount()).toBe(0)
    await act(async () => [...source, ...layout].forEach((respond) => respond()))
    await flushFrames()
    expect(list.drops).toEqual([])
    if (reason !== 'unmount') {
      expect(list.board.locked).toBe(false)
      expect(list.board.drag).toBeNull()
    }
  }
)

it.each(['filter', 'search', 'overlay', 'pin order'])(
  'discards a landing on %s change',
  async (context) => {
    const list = mountTalk()
    await act(async () => {
      list.sensor.onPressIn?.()
      list.sensor.onDragStart?.(start, 'mouse')
    })
    act(() => list.sensor.onDrop?.(end))
    expect(list.board.drag?.landing).toBe(true)
    if (context === 'pin order') {
      list.change('list', ['a', 'c', 'b'])
    } else {
      list.change(context)
    }
    await flushFrames()
    expect(list.drops).toEqual([])
    expect(list.board.locked).toBe(false)
    expect(list.board.drag).toBeNull()
  }
)

it('suppresses the inner list presses for the duration of a pin landing', async () => {
  const mock = createMockPodChat()
  const bots = await mock.listBots()
  const pinned = bots.slice(0, 3)
  const ignore = () => {}
  const props: PodTalkListProps = {
    covered: false,
    wide: false,
    bottomInset: 0,
    bots,
    pinned,
    host: mock.getHost(),
    groups: podDemoGroups(),
    glyphOf: podGlyphFor,
    groupId: null,
    selectedBotId: null,
    filter: 'all',
    query: '',
    searchOpen: false,
    loading: false,
    refreshing: false,
    error: null,
    now: Date.now(),
    creatingThread: false,
    onSelectBot: ignore,
    onTogglePin: ignore,
    onDropBot: ignore,
    onPlaceGroup: ignore,
    onBotMenu: ignore,
    onGroup: ignore,
    onToggleSection: ignore,
    onManageGroups: ignore,
    onAddToGroup: ignore,
    onFilter: ignore,
    onQuery: ignore,
    onOpenSearch: ignore,
    onCloseSearch: ignore,
    onNewThread: ignore,
    onOpenHost: ignore,
    onRefresh: ignore,
    onRetry: ignore
  }
  await act(async () => {
    tree = create(<PodTalkList {...props} />, {
      createNodeMock: () => {
        const node = measured(0, 0, 300, 450)
        const measure = node.measureInWindow
        return Object.defineProperty(new EventTarget(), 'measureInWindow', {
          get: () => measure,
          set: ignore
        })
      }
    })
  })
  const getButtons = () =>
    tree!.root
      .findAllByType(Pressable)
      .filter(
        ({ props }) =>
          typeof props.testID === 'string' &&
          /^pod-(pinned-|bot-row-|group-pill-)/.test(props.testID)
      )
  const stage = tree!.root.findByType(PodTalkListStage).props
  const tileRef: Parameters<typeof PodTalkListStage>[0]['tileRef'] = stage.tileRef
  const sensorOf: Parameters<typeof PodTalkListStage>[0]['sensorOf'] = stage.sensorOf
  pinned.forEach((bot, index) => tileRef(bot.id)(measured(index * 100, 30, 100, 88)))
  const sensor = sensorOf(pinned[0]!)
  await act(async () => {
    sensor.onPressIn?.()
    sensor.onDragStart?.({ x: 40, y: 64 }, 'mouse')
  })
  act(() => sensor.onDrop?.({ x: 240, y: 64 }))
  const blocked = getButtons()
  expect(blocked.length).toBeGreaterThan(3)
  expect(blocked.every((button) => button.props.disabled === true)).toBe(true)
  await flushFrames()
  expect(getButtons().every((button) => button.props.disabled === false)).toBe(true)
})

it('uses the release coordinate when the sort handle is released while measuring', async () => {
  const placed: [string, number][] = []
  let sorter!: ReturnType<typeof usePodSortable>
  function Sheet() {
    sorter = usePodSortable({
      enabled: true,
      context: 'sheet',
      ids: stageIds,
      axis: 'y',
      onPlace: (id, index) => placed.push([id, index])
    })
    return null
  }
  act(() => {
    tree = create(<Sheet />)
  })
  const callbacks: (() => void)[] = []
  stageIds.forEach((id, index) => sorter.itemRef(id)(measured(0, index * 60, 100, 60, callbacks)))
  const sensor = sorter.sensorFor('a')
  act(() => {
    sensor.onPressIn?.()
    sensor.onDragStart?.({ x: 30, y: 30 }, 'touch')
    sensor.onDrop?.({ x: 30, y: 150 })
  })
  await act(async () => callbacks.forEach((respond) => respond()))
  await flushFrames()
  expect(placed).toEqual([['a', 2]])
  expect(sorter.locked).toBe(false)
})

it('stops scheduling scroll frames at the range limit and can restart after growth', async () => {
  const strip = podScroller('x')
  strip.state.size = 100
  strip.props.onContentSizeChange(130, 10)
  let frames = 0
  const startScroll = () =>
    podFrameLoop((ms) => {
      frames += 1
      return podScrollFrame(strip, 1, ms)
    })
  strip.subscribeBounds(startScroll)
  startScroll()
  await flushFrames()
  expect([strip.state.offset, frames, vi.getTimerCount()]).toEqual([30, 3, 0])
  strip.props.onContentSizeChange(234, 10)
  await flushFrames()
  expect([strip.state.offset, frames, vi.getTimerCount()]).toEqual([134, 11, 0])
})
