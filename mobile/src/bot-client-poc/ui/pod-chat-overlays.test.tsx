import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import type { PodMessage } from '../core/pod-chat-model'
import { usePodChatSearch } from './use-pod-chat-search'
import { POD_LAYER, podTopLayer, usePodDismiss, type PodLayerLevel } from './use-pod-dismiss'

const back = vi.hoisted(() => {
  const listeners: (() => boolean)[] = []
  return { listeners, removed: 0 }
})

vi.mock('react-native', () => ({
  Platform: { OS: 'android' },
  BackHandler: {
    addEventListener: (_event: string, listener: () => boolean) => {
      back.listeners.push(listener)
      return {
        remove: () => {
          back.listeners.splice(back.listeners.indexOf(listener), 1)
          back.removed += 1
        }
      }
    }
  }
}))

let tree: ReactTestRenderer | undefined
afterEach(() => {
  act(() => tree?.unmount())
  tree = undefined
  back.removed = 0
})

/** Android's back button: the newest listener that takes it wins, as the system calls them. */
function pressBack(): boolean {
  return back.listeners.at(-1)?.() ?? false
}

function Layer({ level, onDismiss }: { level: PodLayerLevel; onDismiss: (() => void) | null }) {
  usePodDismiss(onDismiss, level)
  return null
}

it('picks the highest layer, the newest within a level', () => {
  expect(podTopLayer([])).toBeNull()
  const sheet = { level: POD_LAYER.sheet, name: 'sheet' }
  const menu = { level: POD_LAYER.popover, name: 'menu' }
  const profile = { level: POD_LAYER.profile, name: 'profile' }
  expect(podTopLayer([menu, profile, sheet])).toBe(menu)
  expect(podTopLayer([profile, sheet])).toBe(sheet)
  const later = { level: POD_LAYER.sheet, name: 'later' }
  expect(podTopLayer([sheet, later, profile])).toBe(later)
})

it('closes only the topmost layer on back, whatever order the layers mounted in', () => {
  const closed: string[] = []
  const close = (name: string) => () => closed.push(name)
  // The menu mounts first, yet it is the one on top.
  act(() => {
    tree = create(
      <>
        <Layer level={POD_LAYER.popover} onDismiss={close('menu')} />
        <Layer level={POD_LAYER.profile} onDismiss={close('profile')} />
        <Layer level={POD_LAYER.screen} onDismiss={close('chat')} />
      </>
    )
  })
  expect(back.listeners).toHaveLength(1)
  expect(pressBack()).toBe(true)
  expect(closed).toEqual(['menu'])
  act(() =>
    tree!.update(
      <>
        <Layer level={POD_LAYER.popover} onDismiss={null} />
        <Layer level={POD_LAYER.profile} onDismiss={close('profile')} />
        <Layer level={POD_LAYER.screen} onDismiss={close('chat')} />
      </>
    )
  )
  expect(pressBack()).toBe(true)
  expect(closed).toEqual(['menu', 'profile'])
})

it('leaves back to the system once nothing is open', () => {
  act(() => {
    tree = create(<Layer level={POD_LAYER.sheet} onDismiss={() => {}} />)
  })
  expect(back.listeners).toHaveLength(1)
  act(() => tree!.update(<Layer level={POD_LAYER.sheet} onDismiss={null} />))
  expect(back.listeners).toHaveLength(0)
  expect(back.removed).toBe(1)
  expect(pressBack()).toBe(false)
})

const say = (id: string, text: string): PodMessage => ({
  kind: 'text',
  id,
  role: 'assistant',
  text,
  at: 0,
  streaming: false
})

it('searches the open chat: newest hit first, arrows round the ends, each move a jump', () => {
  const jumps: string[] = []
  let search!: ReturnType<typeof usePodChatSearch>
  function Screen({ messages }: { messages: readonly PodMessage[] }) {
    search = usePodChatSearch(messages, (id) => jumps.push(id))
    return null
  }
  const messages = [say('a', 'E2E を流す'), say('b', '文面の確認'), say('c', 'e2e の結果')]
  act(() => {
    tree = create(<Screen messages={messages} />)
  })
  // Closed: nothing is searched and nothing is highlighted.
  expect(search).toMatchObject({ open: false, currentId: null, count: '0 / 0', canStep: false })
  act(() => search.openSearch())
  act(() => search.change('e2e'))
  expect(search).toMatchObject({ currentId: 'c', count: '2 / 2', canStep: true })
  expect(jumps).toEqual(['c'])
  act(() => search.step(-1))
  expect(search).toMatchObject({ currentId: 'a', count: '1 / 2' })
  act(() => search.step(-1))
  expect(search).toMatchObject({ currentId: 'c', count: '2 / 2' })
  expect(jumps).toEqual(['c', 'a', 'c'])
  // A row arriving while the search is open never moves the reader off the hit they are on.
  act(() => tree!.update(<Screen messages={[...messages, say('d', 'E2E 完了')]} />))
  expect(search).toMatchObject({ currentId: 'c', count: '2 / 3' })
  expect(jumps).toEqual(['c', 'a', 'c'])
  // One hit: an arrow still brings it back into view.
  act(() => search.change('文面'))
  expect(search).toMatchObject({ currentId: 'b', count: '1 / 1' })
  act(() => search.step(1))
  expect(jumps).toEqual(['c', 'a', 'c', 'b', 'b'])
  act(() => search.change('見つからない'))
  expect(search).toMatchObject({ currentId: null, count: '0 / 0', canStep: false })
  act(() => search.close())
  expect(search).toMatchObject({ open: false, query: '', currentId: null })
})
