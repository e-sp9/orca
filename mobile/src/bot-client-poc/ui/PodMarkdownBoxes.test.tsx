import { StrictMode } from 'react'
import { Pressable } from 'react-native'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import { PodMarkdown } from './PodMarkdown'

vi.mock('react-native', () => ({
  Linking: {},
  Platform: { select: (options: { default: string }) => options.default },
  Pressable: 'button',
  ScrollView: 'div',
  StyleSheet: { create: (styles: unknown) => styles },
  Text: 'span',
  View: 'div'
}))
vi.mock('react-native-svg', () => ({
  default: 'svg',
  Circle: 'circle',
  Path: 'path',
  Rect: 'rect'
}))
const { setStringAsync } = vi.hoisted(() => ({ setStringAsync: vi.fn() }))
vi.mock('expo-clipboard', () => ({ setStringAsync }))

let tree: ReactTestRenderer | undefined
afterEach(() => {
  act(() => tree?.unmount())
  tree = undefined
  vi.useRealTimers()
})

it('does not schedule copy feedback when a pending clipboard write finishes after unmount', async () => {
  vi.useFakeTimers()
  let finish!: (done: boolean) => void
  setStringAsync.mockReturnValue(
    new Promise<boolean>((resolve) => {
      finish = resolve
    })
  )
  act(() => {
    tree = create(
      <StrictMode>
        <PodMarkdown text={'```ts\nconst value = 1\n```'} />
      </StrictMode>
    )
  })
  const press = tree!.root.findByType(Pressable).props.onPress as () => void
  act(press)
  expect(setStringAsync).toHaveBeenCalledWith('const value = 1')
  act(() => tree?.unmount())
  tree = undefined
  await act(async () => {
    finish(true)
  })
  expect(vi.getTimerCount()).toBe(0)
})
