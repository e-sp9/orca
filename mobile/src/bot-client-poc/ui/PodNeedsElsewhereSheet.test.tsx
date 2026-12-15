// @vitest-environment happy-dom
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import type * as RN from 'react-native'
import { Pressable, Text, TextInput } from 'react-native'
import { afterEach, expect, it, vi } from 'vitest'
import { createMockPodChat } from '../adapters/mock-pod-chat'
import type { PodChatFacade } from '../core/pod-chat-facade'
import { PodChatShell } from './PodChatShell'
import { PodNeedsElsewhereSheet } from './PodNeedsElsewhereSheet'

vi.mock('react-native', async () => {
  const web = await vi.importActual<typeof RN>('react-native-web')
  return {
    ...web,
    Keyboard: { ...web.Keyboard, metrics: () => undefined },
    useWindowDimensions: () => ({ width: 390, height: 844, scale: 1, fontScale: 1 })
  }
})
vi.mock('react-native-svg', () => import('../web-preview/react-native-svg-preview-shim'))
vi.mock('react-native-webview', () => ({ WebView: 'WebView' }))
vi.mock('expo-clipboard', () => ({}))
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: async () => null }
}))
let tree: ReactTestRenderer
afterEach(async () => {
  await act(async () => tree?.unmount())
})
const button = (id: string) => tree.root.findAllByType(Pressable).find((n) => n.props.testID === id)
const press = async (id: string, long = false) =>
  act(async () => {
    button(id)!.props[long ? 'onLongPress' : 'onPress']({ nativeEvent: {}, currentTarget: null })
  })
const text = () =>
  tree.root
    .findAllByType(Text)
    .map((n) => [n.props.children].flat().join(''))
    .join(' ')
const demo = () => createMockPodChat({ needs: 'elsewhere', streamDelayMs: 0 })
async function mount(facade: PodChatFacade) {
  await act(async () => {
    tree = create(
      <PodChatShell
        facade={facade}
        initialBotId="release"
        initialView="chat"
        insets={{ top: 0, bottom: 0 }}
        mode="light"
        followingSystem
        onMode={() => {}}
        onPairScan={() => {}}
        onPairPaste={() => {}}
      />
    )
  })
}

it('reads details only on open, answers a deleted item, then handles free input and ended chats', async () => {
  const mock = demo()
  const read = vi.fn(mock.listItemAsks)
  await mount({ ...mock, listItemAsks: read })
  expect(read.mock.calls.some((c) => c[1] === null)).toBe(false)
  await press('pod-needs-elsewhere')
  expect(text()).toContain('削除したチャット「見積もり比較」')
  expect(text()).toContain('回答は Home に届きます')
  expect(button('pod-elsewhere-open-chat')).toBeUndefined()
  expect(
    tree.root
      .findByType(PodNeedsElsewhereSheet)
      .findAllByType(Pressable)
      .find((n) => n.props.testID === 'pod-ask-context')?.props.accessibilityState.expanded
  ).toBe(true)
  await press('pod-choice-item:demo-item-21:e21-B')
  expect(text()).toContain('回答を送りました。続きは Home に届きます')
  expect(text()).toContain('終了したチャット「以前の Home」')
  await press('pod-elsewhere-next')
  const id = 'item:demo-item-23:e23'
  const field = tree.root
    .findAllByType(TextInput)
    .find((n) => n.props.testID === `pod-ask-other-input-${id}-0`)
  await act(async () => field!.props.onChangeText('佐藤'))
  await press(`pod-ask-submit-${id}`)
  await press('pod-choice-item:demo-item-9:e9-A')
  expect(button('pod-needs-elsewhere')).toBeUndefined()
})
it('keeps Home reachable after the last deleted item is answered from a side chat', async () => {
  const mock = demo()
  await mount({
    ...mock,
    listNeedsYou: async (...args) =>
      (await mock.listNeedsYou(...args)).filter((r) => r.itemNumber === 21)
  })
  await press('pod-quick-release:hotfix')
  await press('pod-needs-elsewhere')
  await press('pod-choice-item:demo-item-21:e21-B')
  expect(button('pod-sheet-needs-elsewhere-close')).toBeUndefined()
  expect(button('pod-toast-action')?.props.accessibilityLabel).toBe('Home を開く')
  await press('pod-toast-action')
  expect(button('pod-quick-release:home')?.props.accessibilityState.selected).toBe(true)
})

it('keeps the selection after a refusal and reads the replacement question', async () => {
  const mock = demo()
  const read = vi.fn(mock.listItemAsks)
  await mount({
    ...mock,
    listItemAsks: read,
    answer: async () => ({ status: 'rejected', message: 'この項目は回答前に変わりました' })
  })
  await press('pod-needs-elsewhere')
  read.mockClear()
  const option = 'pod-choice-item:demo-item-21:e21-B'
  await press(option)
  expect(text()).toContain('この項目は回答前に変わりました')
  expect(button(option)?.props.accessibilityState).toEqual({ checked: true, disabled: false })
  expect(read.mock.calls.some((c) => c[1] === null)).toBe(true)
})
it.each(['hotfix', 'notes'])(
  'restores the hidden %s tab and leaves chat-only questions in their chat',
  async (id) => {
    await mount(demo())
    const quick = `pod-quick-release:${id}`
    await press(quick, true)
    await press('pod-thread-actions-hide')
    expect(button(quick)).toBeUndefined()
    await press('pod-needs-elsewhere')
    await press(id === 'hotfix' ? 'pod-elsewhere-next' : 'pod-elsewhere-previous')
    expect(text()).toContain('非表示のチャット')
    if (id === 'notes') {
      expect(tree.root.findByType(PodNeedsElsewhereSheet).findAllByType(TextInput)).toHaveLength(0)
    }
    await press('pod-elsewhere-open-chat')
    expect(button(quick)?.props.accessibilityState.selected).toBe(true)
    expect(button('pod-needs-elsewhere')?.props.accessibilityLabel).toContain('3 件')
  }
)
it.each(['terminal', 'unlisted'])('offers no open action for %s items', async (kind) => {
  const mock = demo()
  await mount({
    ...mock,
    listThreads: async (...args) =>
      (await mock.listThreads(...args)).flatMap((t) =>
        t.chatId !== 'release:home-old'
          ? [t]
          : kind === 'unlisted'
            ? []
            : [{ ...t, closed: false, run: { automationId: 'a', runId: 'b' } }]
      )
  })
  await press('pod-needs-elsewhere')
  await press('pod-elsewhere-next')
  expect(text()).toContain(kind === 'terminal' ? 'ターミナル実行' : '一覧にないチャット')
  expect(button('pod-elsewhere-open-chat')).toBeUndefined()
  expect(text()).not.toContain('回答は Home に届きます')
})
