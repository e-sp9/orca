import type { ComponentProps } from 'react'
import { View } from 'react-native'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import { PodChatLayout } from './PodChatLayout'

vi.mock('react-native', () => ({
  Platform: { OS: 'android' },
  Pressable: 'button',
  StyleSheet: { create: (styles: unknown) => styles, hairlineWidth: 1, absoluteFill: {} },
  View: 'div'
}))

it('hides the Fold list from interaction and accessibility while the chat menu is open', () => {
  const props = {
    wide: true,
    showSidebar: true,
    showMobileList: false,
    topInset: 0,
    bottomInset: 0,
    list: <View testID="talk-list" />,
    chat: <View testID="chat" />,
    sheet: null,
    toast: null,
    onCloseMenu: () => {}
  } satisfies ComponentProps<typeof PodChatLayout>
  let tree!: ReactTestRenderer
  act(() => {
    tree = create(<PodChatLayout {...props} />)
  })
  try {
    const listContainer = () => tree.root.findByProps({ testID: 'talk-list' }).parent
    expect(listContainer()?.props).toMatchObject({
      pointerEvents: 'none',
      accessibilityElementsHidden: true,
      importantForAccessibility: 'no-hide-descendants'
    })
    const dismiss = { testID: 'pod-menu-outside-list' }
    expect(tree.root.findByProps(dismiss).props.tabIndex).toBe(-1)
    expect(listContainer()?.findAllByProps(dismiss)).toHaveLength(0)

    act(() => {
      tree.update(<PodChatLayout {...props} onCloseMenu={null} />)
    })
    expect(listContainer()?.props).toMatchObject({
      pointerEvents: 'auto',
      accessibilityElementsHidden: false,
      importantForAccessibility: 'auto'
    })
    expect(tree.root.findAllByProps(dismiss)).toHaveLength(0)
  } finally {
    act(() => tree.unmount())
  }
})
