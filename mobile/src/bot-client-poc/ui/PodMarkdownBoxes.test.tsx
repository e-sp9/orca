import { StrictMode } from 'react'
import { Pressable } from 'react-native'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import { PodMarkdown } from './PodMarkdown'

vi.mock('react-native', () => ({
  Linking: {},
  Platform: { OS: 'web', select: (options: { default: string }) => options.default },
  Pressable: 'button',
  ScrollView: 'div',
  StyleSheet: { create: (styles: unknown) => styles },
  Text: 'span',
  useWindowDimensions: () => ({ fontScale: 1 }),
  View: 'div'
}))
vi.mock('react-native-svg', () => ({
  default: 'svg',
  Circle: 'circle',
  Defs: 'defs',
  LinearGradient: 'linearGradient',
  Path: 'path',
  Rect: 'rect',
  Stop: 'stop'
}))
const { setStringAsync } = vi.hoisted(() => ({ setStringAsync: vi.fn() }))
vi.mock('expo-clipboard', () => ({ setStringAsync }))

let tree: ReactTestRenderer | undefined
afterEach(() => {
  act(() => tree?.unmount())
  tree = undefined
  vi.useRealTimers()
})

it('exposes the Markdown heading levels on web', () => {
  act(() => {
    tree = create(
      <PodMarkdown text={'# One\n## Two\n### Three\n#### Four\n##### Five\n###### Six'} />
    )
  })
  const headings = tree!.root
    .findAllByType('span')
    .filter((node) => node.props.accessibilityRole === 'header')
  expect(headings.map((node) => node.props['aria-level'])).toEqual([1, 2, 3, 4, 5, 6])
})

it('exposes list rows and task markers without adding checkbox controls', () => {
  act(() => {
    tree = create(<PodMarkdown text={'- Plain\n  1. Nested\n- [x] Finished\n- [ ] Open'} />)
  })
  const views = tree!.root.findAllByType('div')
  const lists = views.filter((node) => node.props.accessibilityRole === 'list')
  const items = views.filter((node) => node.props.role === 'listitem')
  expect(lists.map((list) => items.filter((item) => item.parent === list).length)).toEqual([3, 1])
  expect(
    items.flatMap((item) =>
      item
        .findAllByType('div')
        .filter((node) => node.props.accessibilityRole === 'image')
        .map((node) => node.props.accessibilityLabel)
    )
  ).toEqual(['完了', '未完了'])
  expect(
    views.some(
      (node) => node.props.role === 'checkbox' || node.props.accessibilityRole === 'checkbox'
    )
  ).toBe(false)
})

it('exposes Markdown table headers and cells in their rows on web', () => {
  act(() => {
    tree = create(
      <PodMarkdown
        text={'| Name | Status |\n| --- | --- |\n| Build | Ready |\n| Tests | Passed |'}
      />
    )
  })

  const table = tree!.root.find((node) => node.type === 'div' && node.props.role === 'table')
  const rows = table.findAll(
    (node) => node.type === 'div' && node.props.role === 'row' && node.parent === table
  )
  expect(
    rows.map((row) =>
      row
        .findAllByType('div')
        .filter((node) => node.parent === row)
        .map((node) => [node.props.role, node.findByType('span').children.join('')])
    )
  ).toEqual([
    [
      ['columnheader', 'Name'],
      ['columnheader', 'Status']
    ],
    [
      ['cell', 'Build'],
      ['cell', 'Ready']
    ],
    [
      ['cell', 'Tests'],
      ['cell', 'Passed']
    ]
  ])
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

it('fades the right edge of a code block only while more of it lies that way', () => {
  act(() => {
    tree = create(<PodMarkdown text={'```ts\nconst value = 1 // a long line\n```'} />)
  })
  const fades = () => tree!.root.findAllByType('linearGradient').length
  const scroller = tree!.root.find((node) => node.type === 'div' && node.props.horizontal === true)
  // Nothing is measured yet.
  expect(fades()).toBe(0)
  act(() => {
    scroller.parent!.props.onLayout({ nativeEvent: { layout: { width: 280, height: 60 } } })
    scroller.props.onContentSizeChange(640, 60)
  })
  expect(fades()).toBe(1)
  // Scrolled to the end of the line: the fade goes.
  act(() => scroller.props.onScroll({ nativeEvent: { contentOffset: { x: 360 } } }))
  expect(fades()).toBe(0)
  act(() => scroller.props.onScroll({ nativeEvent: { contentOffset: { x: 100 } } }))
  expect(fades()).toBe(1)
})
