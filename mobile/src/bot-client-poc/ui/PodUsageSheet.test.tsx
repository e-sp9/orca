// @vitest-environment happy-dom

import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { AccessibilityInfo, Pressable, StyleSheet, Text, View } from 'react-native'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMockPodChat } from '../adapters/mock-pod-chat'
import { demoPodUsage, type PodDemoUsageScenario } from '../adapters/mock-pod-chat-demo-usage'
import { createRpcPodChatUsage } from '../adapters/rpc-pod-chat-usage'
import { deferredRpcClient, hostUsageSnapshot } from '../adapters/rpc-pod-chat-usage.test-fixture'
import { POD_USAGE_EMPTY_STATE, type PodUsageState } from '../core/pod-usage-model'
import { PodChatShell } from './PodChatShell'
import { PodUsageSheet } from './PodUsageSheet'
import { POD_DARK, POD_LIGHT, PodThemeContext } from './pod-theme'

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
  default: { getItem: async () => null }
}))

const NOW = new Date(2026, 11, 12, 12, 40).getTime()
const ignore = () => {}
let tree: ReactTestRenderer | undefined

afterEach(async () => {
  await act(async () => tree?.unmount())
  tree = undefined
  vi.restoreAllMocks()
  dimensions.width = 390
  dimensions.fontScale = 1
})

function ready(scenario: PodDemoUsageScenario, extra: Partial<PodUsageState> = {}): PodUsageState {
  return {
    ...POD_USAGE_EMPTY_STATE,
    status: 'ready',
    usage: demoPodUsage(scenario, NOW),
    live: true,
    ...extra
  }
}

async function renderSheet(
  state: PodUsageState,
  connected = true,
  onRefresh = ignore,
  theme = POD_LIGHT
) {
  await act(async () => {
    tree = create(
      <PodThemeContext.Provider value={theme}>
        <PodUsageSheet
          state={state}
          connected={connected}
          now={NOW}
          bottomInset={0}
          topInset={0}
          origin={null}
          onClose={ignore}
          onRefresh={onRefresh}
        />
      </PodThemeContext.Provider>
    )
  })
}

function texts(): string[] {
  return (tree?.root.findAllByType(Text) ?? []).flatMap((node) => {
    const children: unknown[] = [node.props.children].flat()
    const own = children.filter((child) => typeof child === 'string' || typeof child === 'number')
    return own.length > 0 ? [own.join('')] : []
  })
}

function pressable(testID: string): ReactTestInstance | undefined {
  return tree?.root.findAllByType(Pressable).find((node) => node.props.testID === testID)
}

function shown(testID: string): boolean {
  return (tree?.root.findAllByProps({ testID }).length ?? 0) > 0
}

function row(testID: string): ReactTestInstance | undefined {
  return tree?.root.findAllByType(View).find((node) => node.props.testID === testID)
}

async function press(testID: string) {
  const button = pressable(testID)
  if (!button) {
    throw new Error(`Missing ${testID}`)
  }
  await act(async () => button.props.onPress({ nativeEvent: {}, currentTarget: null }))
}

describe('the usage sheet', () => {
  it.each([
    ['light', POD_LIGHT],
    ['dark', POD_DARK]
  ] as const)('keeps a track outline for an unused window in %s', async (_, theme) => {
    await renderSheet(ready('normal'), true, ignore, theme)
    const unused = row('pod-usage-row-gemini-third-party:five-hour')
    expect(unused?.props.accessibilityValue.now).toBe(0)
    const outline = unused?.findAllByType(View).find((node) => node.props.pointerEvents === 'none')
    expect(StyleSheet.flatten(outline?.props.style)).toMatchObject({
      borderWidth: 1,
      borderColor: theme.borderStrong
    })
  })

  it('shows Claude, ChatGPT and Gemini in order, each window used and left, in PodChat’s words', async () => {
    await renderSheet(ready('normal'))
    const words = texts()
    expect(words.filter((word) => ['Claude', 'ChatGPT', 'Gemini'].includes(word))).toEqual([
      'Claude',
      'ChatGPT',
      'Gemini'
    ])
    expect(words).toEqual(
      expect.arrayContaining([
        '使用量とリミット',
        '5時間',
        '週次',
        'Fable（週次）',
        '3% 使用',
        '・ 残り 97%',
        'Gemini モデル',
        'Claude・GPT 枠',
        '未使用（開始後に計測）',
        '15:09 リセット（あと 2時間29分）',
        '今すぐ更新',
        '1分前に更新'
      ])
    )
    expect(words).not.toContain('残りわずか')
    expect(JSON.stringify(tree?.toJSON())).not.toMatch(/orca|codex|antigravity/i)
  })

  it('reads each window as one progress bar with its whole sentence', async () => {
    await renderSheet(ready('tight'))
    const claude = row('pod-usage-row-claude-main:five-hour')
    expect(claude?.props).toMatchObject({
      accessible: true,
      accessibilityRole: 'progressbar',
      accessibilityValue: { min: 0, max: 100, now: 86 },
      accessibilityLabel:
        'Claude、5時間。86パーセント使用、残り14パーセント、残りわずか。15時9分にリセット、あと2時間29分'
    })
    const side = row('pod-usage-row-gemini-third-party:weekly')
    expect(side?.props.accessibilityLabel).toContain('Gemini、Claude・GPT 枠、週次。82パーセント')
    expect(texts().filter((word) => word === '残りわずか')).toHaveLength(2)
  })

  it('marks a used-up window and says when it 回復, and notes ChatGPT’s reset credits', async () => {
    await renderSheet(ready('limit'))
    const words = texts()
    expect(words).toContain('100% 使用')
    expect(words).toContain('上限到達')
    expect(words).toContain('14:00 に回復（あと 1時間20分）')
    expect(words).toContain('リセットクレジット：2回分あり（次の失効 12/20）')
    const limited = row('pod-usage-row-claude-main:five-hour')
    const limitedWords = limited?.findAllByType(Text).map((node) => node.props.children)
    expect(limitedWords?.some((word) => String(word).startsWith('・ 残り'))).toBe(false)
  })

  it('keeps a failed provider’s last values under a note, and falls back to Gemini without a breakdown', async () => {
    await renderSheet(ready('partial'))
    expect(texts()).toContain(
      '09:40 時点の値です。サインインし直す必要があります。ホスト側で確認してください'
    )
    expect(shown('pod-usage-row-gemini-main:five-hour')).toBe(true)
    expect(texts()).not.toContain('Gemini モデル')
  })

  it('says what is not set up', async () => {
    await renderSheet(ready('empty'))
    expect(texts().filter((word) => word === '未設定')).toHaveLength(3)
    expect(texts()).toContain('このホストでは Claude・ChatGPT・Gemini が設定されていません')
  })

  it('warns that an old reading may no longer hold, and that a past reset waits for the next', async () => {
    await renderSheet(ready('stale'))
    expect(texts()).toEqual(expect.arrayContaining(['3時間前に更新', '古い可能性があります']))
    const expired = row('pod-usage-row-claude-main:five-hour')
    expect(expired?.findAllByType(Text).map((node) => node.props.children)).toEqual([
      '5時間',
      '更新待ち'
    ])
    expect(expired?.props.accessibilityLabel).toBe('Claude、5時間。更新待ち')
    expect(expired?.props.accessibilityRole).toBeUndefined()
    expect(expired?.props.accessibilityValue).toBeUndefined()
  })

  it.each([
    [POD_USAGE_EMPTY_STATE, true, '使用量を読み込み中…'],
    [POD_USAGE_EMPTY_STATE, false, 'ホストに接続すると表示されます'],
    [
      { ...POD_USAGE_EMPTY_STATE, status: 'unreadable' as const },
      true,
      'このバージョンでは使用量を表示できません'
    ],
    [
      { ...POD_USAGE_EMPTY_STATE, status: 'unavailable' as const },
      true,
      'このホストでは使用量を読み取れません'
    ]
  ])('with nothing to show says so (%#)', async (state, connected, notice) => {
    await renderSheet(state, connected)
    expect(texts()).toContain(notice)
  })

  it('lets 今すぐ更新 be pressed only while it can run', async () => {
    const pressed: string[] = []
    await renderSheet(ready('normal'), true, () => pressed.push('refresh'))
    await press('pod-usage-refresh')
    expect(pressed).toEqual(['refresh'])
    expect(pressable('pod-usage-refresh')?.props.accessibilityState).toEqual({
      disabled: false,
      busy: false
    })

    await renderSheet(
      ready('normal', {
        refresh: { running: true, availableAt: null, lastResult: null }
      })
    )
    expect(texts()).toContain('更新中…')
    expect(pressable('pod-usage-refresh')?.props).toMatchObject({
      disabled: true,
      accessibilityState: { disabled: true, busy: true }
    })

    await renderSheet(
      ready('normal', {
        refresh: { running: false, availableAt: NOW + 30_000, lastResult: 'ok' }
      })
    )
    expect(texts()).toEqual(expect.arrayContaining(['更新済み', '少し待つと再度更新できます']))
    expect(pressable('pod-usage-refresh')?.props).toMatchObject({
      disabled: true,
      accessibilityLabel: '更新済み。少し待つと再度更新できます'
    })

    await renderSheet(ready('normal'), false)
    expect(texts()).toContain('未接続')
    expect(pressable('pod-usage-refresh')?.props.disabled).toBe(true)
  })

  it('stacks a row’s numbers under its label on a narrow screen with large text, never cutting them', async () => {
    dimensions.width = 320
    dimensions.fontScale = 1.35
    await renderSheet(ready('tight'))
    const claude = row('pod-usage-row-claude-main:five-hour')
    const head = claude?.findAllByType(View)[1]
    expect(head?.props.style).toEqual(
      expect.arrayContaining([expect.objectContaining({ flexDirection: 'column' })])
    )
    // Every word of the rows, the notes and the footer wraps rather than being cut short.
    const sections = (tree?.root.findAllByType(View) ?? []).filter((node) =>
      /^pod-usage-(provider-|updated)/.test(String(node.props.testID))
    )
    expect(sections.length).toBe(4)
    const cut = sections
      .flatMap((section) => section.findAllByType(Text))
      .filter((node) => node.props.numberOfLines !== undefined)
    expect(cut).toHaveLength(0)
  })
})

describe('the way in', () => {
  function shell(
    scenario: PodDemoUsageScenario,
    view: 'list' | 'chat' = 'list',
    usage?: ReturnType<typeof createRpcPodChatUsage>
  ) {
    return (
      <PodChatShell
        facade={{ ...createMockPodChat({ streamDelayMs: 0, usage: scenario }), ...usage }}
        initialBotId="release"
        initialView={view}
        insets={{ top: 0, bottom: 0 }}
        mode="light"
        followingSystem
        onMode={ignore}
        onPairScan={ignore}
        onPairPaste={ignore}
      />
    )
  }

  it.each([
    ['refused', '使用量を更新できませんでした'],
    ['connection changed', 'ホストとの接続が変わったため更新できませんでした']
  ])('reports a %s refresh without success text or speech', async (failure, toast) => {
    const announce = vi.spyOn(AccessibilityInfo, 'announceForAccessibility')
    const rpc = deferredRpcClient()
    await act(async () => {
      tree = create(shell('none', 'list', createRpcPodChatUsage(rpc.client)))
    })
    await press('pod-usage-open')
    await press('pod-usage-refresh')
    await act(async () => {
      if (failure === 'refused') {
        rpc.pending[0].refuse('forbidden', 'Refresh refused')
      } else {
        rpc.link.generation += 1
        rpc.pending[0].reply(hostUsageSnapshot(NOW))
      }
    })
    expect(texts()).toContain(toast)
    expect(texts()).not.toContain('更新済み')
    expect(pressable('pod-usage-refresh')?.props).toMatchObject({
      accessibilityLabel: '今すぐ更新',
      disabled: false
    })
    expect(announce).not.toHaveBeenCalledWith('使用量を更新しました')
  })

  async function renderShell(scenario: PodDemoUsageScenario, view: 'list' | 'chat' = 'list') {
    await act(async () => {
      tree = create(shell(scenario, view))
    })
  }

  it('is a button beside the host’s, whose orange dot goes once the sheet was seen', async () => {
    await renderShell('tight')
    expect(pressable('pod-usage-open')?.props.accessibilityLabel).toBe(
      '使用量とリミット。残りわずかな枠が 2 件あります'
    )
    expect(shown('pod-usage-dot-warning')).toBe(true)
    await press('pod-usage-open')
    expect(shown('pod-sheet-usage')).toBe(true)
    await press('pod-sheet-usage-close')
    expect(shown('pod-sheet-usage')).toBe(false)
    expect(shown('pod-usage-dot-warning')).toBe(false)
  })

  it('keeps the red dot until the window recovers', async () => {
    await renderShell('limit')
    expect(pressable('pod-usage-open')?.props.accessibilityLabel).toBe(
      '使用量とリミット。Claude の 5時間枠、Claude の Fable（週次）枠が上限に達しています'
    )
    await press('pod-usage-open')
    await press('pod-sheet-usage-close')
    expect(shown('pod-usage-dot-limit')).toBe(true)
  })

  it('is quiet when nothing runs low', async () => {
    await renderShell('normal')
    expect(pressable('pod-usage-open')?.props.accessibilityLabel).toBe('使用量とリミット')
    expect(shown('pod-usage-dot-warning') || shown('pod-usage-dot-limit')).toBe(false)
  })

  it('opens from the chat’s … menu too', async () => {
    await renderShell('normal', 'chat')
    await press('pod-chat-menu')
    const popover = tree?.root
      .findAllByProps({ testID: 'pod-chat-popover' })
      .find((node) => typeof node.props.onLayout === 'function')
    await act(async () =>
      popover?.props.onLayout({ nativeEvent: { layout: { width: 390, height: 844 } } })
    )
    await press('pod-chat-popover-usage')
    expect(shown('pod-sheet-usage')).toBe(true)
  })

  it('is absent where the host tells no usage', async () => {
    await renderShell('none', 'chat')
    expect(pressable('pod-usage-open')).toBeUndefined()
    await press('pod-chat-menu')
    expect(pressable('pod-chat-popover-usage')).toBeUndefined()
  })
})
