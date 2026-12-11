// @vitest-environment happy-dom

import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { Pressable, Text, TextInput } from 'react-native'
import { afterEach, expect, it, vi } from 'vitest'
import { createMockPodChat } from '../adapters/mock-pod-chat'
import { POD_GROUP_MAX, type PodBotGroups } from '../core/pod-bot-groups'
import type { PodChatFacade } from '../core/pod-chat-facade'
import { createPodMemoryStore } from '../core/pod-stored'
import { PodChatShell } from './PodChatShell'

const dimensions = vi.hoisted(() => ({ width: 390, height: 844, scale: 1, fontScale: 1 }))
vi.mock('react-native', async () => {
  const web = await vi.importActual<typeof import('react-native')>('react-native-web')
  return {
    ...web,
    Keyboard: { ...web.Keyboard, metrics: () => undefined },
    useWindowDimensions: () => dimensions
  }
})
vi.mock('react-native-svg', () => import('../web-preview/react-native-svg-preview-shim'))
vi.mock('react-native-webview', () => ({ WebView: 'WebView' }))
vi.mock('expo-clipboard', () => ({}))
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: async () => null, setItem: async () => {} }
}))

const ignore = () => {}
let tree: ReactTestRenderer | undefined

afterEach(async () => {
  await act(async () => tree?.unmount())
  tree = undefined
})

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

/** The shell on a phone after the person looked at `design` and came back to the list. */
async function mountShell(facade: PodChatFacade, initialGroups?: PodBotGroups) {
  await act(async () => {
    tree = create(
      <PodChatShell
        facade={facade}
        initialBotId="design"
        initialView="chat"
        initialPinnedIds={['release', 'research']}
        pinnedStore={{ load: async () => null, save: async () => {} }}
        initialGroups={initialGroups}
        groupStore={createPodMemoryStore<PodBotGroups>()}
        insets={{ top: 0, bottom: 0 }}
        mode="light"
        followingSystem
        onMode={ignore}
        onPairScan={ignore}
        onPairPaste={ignore}
      />
    )
  })
  await press('pod-back')
}

const button = (testID: string) =>
  tree?.root.findAllByType(Pressable).find((node) => node.props.testID === testID)
const shown = (testID: string) => (tree?.root.findAllByProps({ testID }).length ?? 0) > 0

async function press(testID: string) {
  const target = button(testID)
  if (!target) {
    throw new Error(`Missing ${testID}`)
  }
  await act(async () => {
    target.props.onPress({ nativeEvent: {}, currentTarget: null })
  })
}

function words(): string[] {
  const root = tree?.root
  if (!root) {
    return []
  }
  const texts = root
    .findAllByType(Text)
    .flatMap((node) => [node.props.children].flat(Infinity))
    .filter((child): child is string => typeof child === 'string')
  const labels = root
    .findAll((node) => typeof node.props.accessibilityLabel === 'string')
    .map((node) => String(node.props.accessibilityLabel))
  const hints = root
    .findAll((node) => typeof node.props.accessibilityHint === 'string')
    .map((node) => String(node.props.accessibilityHint))
  return [...texts, ...labels, ...hints]
}

function expectNoDesktopAppName() {
  expect(words().filter((each) => /orca/i.test(each))).toEqual([])
}

it('opens 新規作成 from ＋ without starting a chat, then starts one with the face picked, once', async () => {
  const mock = createMockPodChat()
  const started = deferred<string>()
  const startThread = vi.fn((_botId: string) => started.promise)
  await mountShell({ ...mock, startThread })

  // The dock is the 要確認 switch and search only.
  expect(shown('pod-filter-needs-you')).toBe(true)
  expect(shown('pod-search-open')).toBe(true)
  expect(shown('pod-groups-open')).toBe(false)

  expect(button('pod-new-open')?.props.accessibilityLabel).toBe('新規作成')
  await press('pod-new-open')
  expect(shown('pod-sheet-new')).toBe(true)
  expect(button('pod-new-open')?.props.accessibilityState).toEqual({ expanded: true })
  expect(startThread).not.toHaveBeenCalled()
  expect(button('pod-new-face-release')?.props.accessibilityLabel).toBe(
    'Release Managerと新しいチャットを始める（ピン留め済み）'
  )
  expectNoDesktopAppName()

  // Neither the bot seen last (design) nor the first pin (release).
  await press('pod-new-face-ops')
  expect(button('pod-new-face-ops')?.props.accessibilityState).toMatchObject({ busy: true })
  expect(button('pod-new-face-release')?.props.disabled).toBe(true)
  await press('pod-new-face-ops')
  expect(startThread.mock.calls).toEqual([['ops']])
  expect(shown('pod-sheet-new')).toBe(true)

  await act(async () => started.resolve('ops:made'))
  expect(shown('pod-sheet-new')).toBe(false)
  expect(shown('pod-chat-pane')).toBe(true)
  expect(startThread).toHaveBeenCalledTimes(1)
})

it('closing 新規作成 makes nothing, and every bot can be searched and picked', async () => {
  const mock = createMockPodChat()
  const startThread = vi.fn(mock.startThread)
  await mountShell({ ...mock, startThread })

  await press('pod-new-open')
  await press('pod-sheet-new-close')
  expect(shown('pod-sheet-new')).toBe(false)

  await press('pod-new-open')
  const faces = new Set(
    tree?.root
      .findAllByType(Pressable)
      .map((node) => String(node.props.testID))
      .filter((id) => id.startsWith('pod-new-face-'))
  )
  // A bot that didn't make the row of faces.
  const hidden = (await mock.listBots()).find((each) => !faces.has(`pod-new-face-${each.id}`))
  if (!hidden) {
    throw new Error('Every demo bot fits the row')
  }
  await press('pod-new-face-all')
  expect(shown('pod-sheet-new-pick')).toBe(true)
  await press('pod-sheet-new-pick-back')
  expect(shown('pod-sheet-new')).toBe(true)
  await press('pod-new-all')

  const search = tree?.root
    .findAllByType(TextInput)
    .find((node) => node.props.testID === 'pod-new-pick-search')
  await act(async () => search?.props.onChangeText('zzz-nothing'))
  expect(shown('pod-new-pick-empty')).toBe(true)
  await act(async () => search?.props.onChangeText(hidden.name.slice(0, 6).toUpperCase()))
  expect(button(`pod-new-pick-${hidden.id}`)).toBeDefined()
  expectNoDesktopAppName()
  expect(startThread).not.toHaveBeenCalled()

  await press(`pod-new-pick-${hidden.id}`)
  expect(startThread.mock.calls).toEqual([[hidden.id]])
  expect(shown('pod-sheet-new-pick')).toBe(false)
  expect(shown('pod-chat-pane')).toBe(true)
})

it('makes a section from ＋, picks its bots in the same sheet and shows it on the list', async () => {
  const mock = createMockPodChat()
  await mountShell(mock)

  await press('pod-new-open')
  await press('pod-new-section-create')
  expect(shown('pod-sheet-group-create')).toBe(true)
  expectNoDesktopAppName()
  await press('pod-group-create-preset-仕事')

  expect(shown('pod-sheet-group-add')).toBe(true)
  expect(button('pod-group-add-done')?.props.accessibilityLabel).toBe('完了')
  await press('pod-group-add-ops')
  await press('pod-group-add-notes')
  expect(button('pod-group-add-done')?.props.accessibilityLabel).toBe('完了（2件）')
  expectNoDesktopAppName()
  await press('pod-group-add-done')

  expect(shown('pod-sheet-group-add')).toBe(false)
  const pill = tree?.root
    .findAllByType(Pressable)
    .find(
      (node) =>
        String(node.props.testID).startsWith('pod-group-pill-') &&
        String(node.props.accessibilityLabel).includes('仕事')
    )
  expect(pill).toBeDefined()
  expect(words()).toContain('「仕事」に Bot を 2 件入れました')
})

it('says a section made empty can take bots later, and offers no thirteenth section', async () => {
  const mock = createMockPodChat()
  await mountShell(mock)
  await press('pod-new-open')
  expect(shown('pod-new-section-manage')).toBe(false)
  await press('pod-new-section-create')
  await press('pod-group-create-preset-メイン')
  await press('pod-sheet-group-add-close')
  expect(words()).toContain('「メイン」を作りました。Bot を長押し・ドラッグして入れられます')
  // The empty section is picked, with its own way to add bots.
  expect(shown('pod-group-empty')).toBe(true)
  await act(async () => tree?.unmount())

  const full: PodBotGroups = {
    groups: Array.from({ length: POD_GROUP_MAX }, (_, index) => ({
      id: `g${index}`,
      name: `セクション${index}`
    })),
    memberOf: new Map(),
    collapsed: []
  }
  await mountShell(createMockPodChat(), full)
  await press('pod-new-open')
  const create = button('pod-new-section-create')
  expect(create?.props.disabled).toBe(true)
  // The detail says the limit; no count beside the label at the limit.
  expect(words()).toContain(`${POD_GROUP_MAX} 個まで作れます。整理から減らせます`)
  expect(words()).not.toContain(`${POD_GROUP_MAX} / ${POD_GROUP_MAX}`)
  expect(shown('pod-new-section-manage')).toBe(true)
})
