// @vitest-environment happy-dom

import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { Pressable, StyleSheet, Text, TextInput } from 'react-native'
import { afterEach, expect, it, vi } from 'vitest'
import { LogicalClientCutoverError } from '../../transport/connection/logical-client-cutover-error'
import { RpcRefusedError } from '../../transport/rpc/rpc-refused-error'
import { fakeRpcClient } from '../adapters/pod-fake-rpc-client.test-fixture'
import { createRpcPodChat } from '../adapters/rpc-pod-chat'
import { createMockPodChat } from '../adapters/mock-pod-chat'
import { POD_GROUP_MAX, type PodBotGroups } from '../core/pod-bot-groups'
import type { PodChatFacade } from '../core/pod-chat-facade'
import { createPodGroupStore } from '../core/pod-group-store'
import { createPodMemoryStore, type PodStore } from '../core/pod-stored'
import { PodChatPane } from './PodChatPane'
import { PodGroupAddSheet } from './PodGroupSheets'
import { PodTalkList } from './PodTalkList'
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
  dimensions.width = 390
  dimensions.fontScale = 1
})

function deferred<T>() {
  return Promise.withResolvers<T>()
}

/** The shell on a phone after the person looked at `design` and came back to the list. */
async function mountShell(
  facade: PodChatFacade,
  initialGroups?: PodBotGroups,
  groupStore: PodStore<PodBotGroups> = createPodMemoryStore()
) {
  await act(async () => {
    tree = create(
      <PodChatShell
        facade={facade}
        initialBotId="design"
        initialView="chat"
        initialPinnedIds={['release', 'research']}
        pinnedStore={{ load: async () => null, save: async () => {} }}
        initialGroups={initialGroups}
        groupStore={groupStore}
        insets={{ top: 0, bottom: 0 }}
        mode="light"
        followingSystem
        onMode={ignore}
        onPairScan={ignore}
        onPairPaste={ignore}
      />
    )
  })
  if (dimensions.width < 600) {
    await press('pod-back')
  }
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

function openChat() {
  const pane = tree?.root.findByType(PodChatPane).props
  return { botId: pane?.bot?.id, chatId: pane?.thread?.chatId }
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
  expect(openChat()).toEqual({ botId: 'ops', chatId: 'ops:made' })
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
  expect(openChat()).toEqual({ botId: hidden.id, chatId: await startThread.mock.results[0]?.value })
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

it('words the host refusal in Japanese before it can reach the toast', async () => {
  const fake = fakeRpcClient({
    'bots.session.start': () => {
      throw new RpcRefusedError('internal_error', "Orca can't run this agent in a chat here.", {
        refusal: {
          code: 'structured_agent_session_unsupported',
          details: { reason: 'hostUnsupported' }
        }
      })
    }
  })
  const rpc = createRpcPodChat({ client: fake.client, host: { id: 'host', name: 'テスト' } })
  await mountShell({ ...createMockPodChat(), startThread: rpc.startThread })
  await press('pod-new-open')
  await press('pod-new-face-ops')
  expect(shown('pod-sheet-new')).toBe(true)
  expect(words()).toContain('この接続先では、この Bot と新しいチャットを始められません')
  expectNoDesktopAppName()
})

it('leaves Fold on its current Bot when a different Bot disappears before its new chat returns', async () => {
  dimensions.width = 840
  const mock = createMockPodChat()
  const started = deferred<string>()
  let removed = false
  await mountShell({
    ...mock,
    listBots: async () => (await mock.listBots()).filter((bot) => !removed || bot.id !== 'ops'),
    startThread: () => started.promise
  })
  // The current Bot is design, the requested Bot is ops and the fallback is the first pin, release.
  const initial = openChat()
  expect(initial.botId).toBe('design')
  await press('pod-new-open')
  await press('pod-new-face-ops')
  removed = true
  await act(async () => tree?.root.findByType(PodTalkList).props.onRefresh())
  expect(shown('pod-new-face-ops')).toBe(false)
  await act(async () => started.resolve('ops:made'))
  expect(openChat()).toEqual(initial)
  expect(shown('pod-sheet-new')).toBe(true)
  expect(words()).toContain('この Bot が見つかりません。一覧を確認してください')
})

it.each([
  ['same', 'success', '新しいチャットを作りました'],
  ['same', 'unknown', 'チャットを作成できたか確認できませんでした。履歴を確認してください'],
  ['other', 'success', null],
  ['other', 'unknown', null]
])('keeps the screen when the %s host changes route before %s', async (host, result, notice) => {
  dimensions.width = 840
  const mock = createMockPodChat()
  const started = deferred<string>()
  const original = { ...mock.getHost(), epoch: 1 }
  let current = original
  await mountShell({ ...mock, getHost: () => current, startThread: () => started.promise })
  const initial = openChat()
  await press('pod-new-open')
  await press('pod-new-face-ops')
  // The transport has changed even if React's host subscription has not heard yet.
  current = { ...original, hostId: host === 'same' ? original.hostId : 'other', epoch: 2 }
  await act(async () => {
    if (result === 'success') {
      started.resolve('ops:made')
    } else {
      started.reject(new LogicalClientCutoverError())
    }
  })
  expect(openChat()).toEqual(initial)
  expect(shown('pod-sheet-new')).toBe(true)
  expect(
    words().filter(
      (word) => word === '新しいチャットを作りました' || word.includes('履歴を確認してください')
    )
  ).toEqual(notice === null ? [] : [notice])
})

it('blocks edits after a failed section read and loads the old data before accepting edits', async () => {
  const getItem = vi
    .fn<() => Promise<string | null>>()
    .mockRejectedValueOnce(new Error('read failed'))
    .mockResolvedValue('{"groups":[{"id":"old","name":"既存"}]}')
  const setItem = vi.fn(async () => {})
  const store = createPodGroupStore({ getItem, setItem })
  await mountShell(createMockPodChat(), undefined, store)
  await press('pod-new-open')
  expect(words()).toContain('セクションを読み込めませんでした')
  expect(button('pod-new-section-create')?.props.disabled).toBe(true)
  expect(setItem).not.toHaveBeenCalled()
  await press('pod-groups-reload')
  expect(button('pod-new-section-create')?.props.disabled).toBe(false)
  await press('pod-new-section-create')
  await press('pod-group-create-preset-仕事')
  const saved = await store.load()
  expect(saved?.groups[0]).toEqual({ id: 'old', name: '既存' })
  expect(setItem).toHaveBeenCalledWith(expect.any(String), expect.stringContaining('既存'))
})

it('does not report a section saved until its failed write can be retried', async () => {
  let persisted: string | null = null
  let failSave = true
  const store = createPodGroupStore({
    getItem: async () => persisted,
    setItem: async (_key, value) => {
      if (failSave) {
        throw new Error('disk full')
      }
      persisted = value
    }
  })
  await mountShell(createMockPodChat(), undefined, store)
  await press('pod-new-open')
  await press('pod-new-section-create')
  await press('pod-group-create-preset-仕事')
  await press('pod-group-add-ops')
  expect(button('pod-group-add-ops')?.props.accessibilityState).toMatchObject({ checked: true })
  expect(words()).toContain('セクションを保存できませんでした')
  expect(button('pod-group-add-done')?.props.disabled).toBe(true)
  await press('pod-group-add-done')
  expect(shown('pod-sheet-group-add')).toBe(true)
  expect(words()).not.toContain('「仕事」に Bot を 1 件入れました')
  expect(await store.load()).toBeNull()
  failSave = false
  await press('pod-groups-retry-save')
  await press('pod-group-add-done')
  expect(shown('pod-sheet-group-add')).toBe(false)
  expect(words()).toContain('「仕事」に Bot を 1 件入れました')
  const saved = await store.load()
  expect(saved?.groups.find((group) => group.id === saved.memberOf.get('ops'))?.name).toBe('仕事')
})

it('selects a new section when its only Bot already appears among the pins', async () => {
  await mountShell(createMockPodChat())
  await press('pod-new-open')
  await press('pod-new-section-create')
  await press('pod-group-create-preset-仕事')
  expect(button('pod-group-add-release')?.props.accessibilityState).toMatchObject({
    checked: false
  })
  await press('pod-group-add-release')
  await press('pod-group-add-done')
  const list = tree?.root.findByType(PodTalkList).props
  expect(list?.groups.groups.find((group: { id: string }) => group.id === list.groupId)?.name).toBe(
    '仕事'
  )
  expect(list?.groups.memberOf.get('release')).toBe(list?.groupId)
})

it('keeps the creation controls at least 48dp and the full long section title readable', async () => {
  dimensions.width = 320
  dimensions.fontScale = 1.35
  await mountShell(createMockPodChat())
  function target(id: string) {
    const style = button(id)?.props.style
    const box = StyleSheet.flatten(typeof style === 'function' ? style({ pressed: false }) : style)
    expect(box.minWidth ?? box.width).toBeGreaterThanOrEqual(48)
    expect(box.minHeight ?? box.height).toBeGreaterThanOrEqual(48)
  }
  target('pod-new-open')
  await press('pod-new-open')
  target('pod-sheet-new-close')
  await press('pod-new-all')
  target('pod-sheet-new-pick-back')
  target('pod-sheet-new-pick-close')
  await press('pod-sheet-new-pick-back')
  await press('pod-new-section-create')
  target('pod-group-create-add')
  target('pod-group-create-preset-仕事')
  const name = '研究開発企画運用技術資料連絡調査分析改善'
  const input = tree?.root
    .findAllByType(TextInput)
    .find((node) => node.props.testID === 'pod-group-create-input')
  await act(async () => input?.props.onChangeText(name))
  await press('pod-group-create-add')
  const texts = tree?.root.findByType(PodGroupAddSheet).findAllByType(Text)
  expect(texts?.find((node) => node.props.children === 'Bot を追加')?.props.accessibilityRole).toBe(
    'header'
  )
  const subtitle = texts?.find((node) => node.props.children === name)
  expect(subtitle).toBeDefined()
  expect(subtitle?.props.numberOfLines).toBeUndefined()
  expect(shown('pod-group-add-done')).toBe(true)
})
