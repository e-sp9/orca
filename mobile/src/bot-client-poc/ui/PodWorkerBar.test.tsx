// @vitest-environment happy-dom

import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { Pressable, Text } from 'react-native'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMockPodChat } from '../adapters/mock-pod-chat'
import { POD_DEMO_PINNED_IDS } from '../adapters/mock-pod-chat-demo-organize'
import type { PodThread, PodThreadWorker } from '../core/pod-chat-model'
import { PodChatShell } from './PodChatShell'
import { PodWorkerBar, usePodWorkerDock } from './PodWorkerBar'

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

const MINUTE = 60_000
const NOW = Date.UTC(2026, 11, 12, 9, 0)
const ignore = () => {}
let tree: ReactTestRenderer | undefined

afterEach(async () => {
  await act(async () => tree?.unmount())
  tree = undefined
})

function worker(key: string, extra: Partial<PodThreadWorker> = {}): PodThreadWorker {
  return { key, title: `task ${key}`, state: 'running', startedAt: NOW - 6 * MINUTE, ...extra }
}

function chat(running: PodThreadWorker[] = []): PodThread {
  return {
    chatId: 'c',
    itemsChatId: 'c',
    title: 'c',
    home: false,
    live: 'idle',
    lastActiveAt: NOW,
    preview: null,
    closed: false,
    ...(running.length ? { running, runningTotal: running.length } : {})
  }
}

function Bar({ thread }: { thread: PodThread }) {
  const dock = usePodWorkerDock(thread, 0)
  return dock.shown ? <PodWorkerBar dock={dock} now={NOW} /> : null
}

function texts(): string[] {
  return (tree?.root.findAllByType(Text) ?? []).flatMap((node) => {
    const children: unknown[] = [node.props.children].flat()
    return [
      children.filter((child) => typeof child === 'string' || typeof child === 'number').join('')
    ]
  })
}

function pressable(testID: string) {
  return tree?.root.findAllByType(Pressable).find((node) => node.props.testID === testID)
}

function shown(testID: string): boolean {
  return (tree?.root.findAllByProps({ testID }).length ?? 0) > 0
}

async function press(testID: string) {
  const button = pressable(testID)
  if (!button) {
    throw new Error(`Missing ${testID}`)
  }
  await act(async () => button.props.onPress({ nativeEvent: {}, currentTarget: null }))
}

describe('the worker bar over the composer', () => {
  it('is away while the chat has no worker out', async () => {
    await act(async () => {
      tree = create(<Bar thread={chat()} />)
    })
    expect(shown('pod-worker-bar')).toBe(false)
  })

  it('names one worker with its task and time, and opens to its row', async () => {
    await act(async () => {
      tree = create(<Bar thread={chat([worker('a', { title: 'E2E を実行', agent: 'codex' })])} />)
    })
    expect(texts()).toEqual(expect.arrayContaining(['ワーカー実行中', ' · E2E を実行', '6分']))
    const toggle = pressable('pod-worker-bar-toggle')
    expect(toggle?.props.accessibilityLabel).toBe('ワーカー実行中、E2E を実行、経過 6分')
    expect(toggle?.props.accessibilityState).toEqual({ expanded: false })
    expect(shown('pod-worker-bar-list')).toBe(false)
    await press('pod-worker-bar-toggle')
    expect(shown('pod-worker-row-a')).toBe(true)
    expect(texts()).toEqual(expect.arrayContaining(['実行中', ' · 6分', 'codex', 'E2E を実行']))
    expect(pressable('pod-worker-bar-toggle')?.props.accessibilityState).toEqual({ expanded: true })
    await press('pod-worker-bar-toggle')
    expect(shown('pod-worker-bar-list')).toBe(false)
  })

  it('counts several, lists each with its state, and names no desktop app', async () => {
    await act(async () => {
      tree = create(
        <Bar
          thread={chat([
            worker('a', { title: '古い', startedAt: NOW - 30 * MINUTE, agent: 'claude' }),
            worker('b', { title: '新しい', startedAt: NOW - 2 * MINUTE, agent: 'codex' }),
            worker('c', { title: '質問', state: 'needs-you' })
          ])}
        />
      )
    })
    expect(texts()).toEqual(expect.arrayContaining(['ワーカー 2件が実行中', ' · 新しい']))
    await press('pod-worker-bar-toggle')
    expect(['pod-worker-row-a', 'pod-worker-row-b', 'pod-worker-row-c'].every(shown)).toBe(true)
    expect(texts()).toEqual(expect.arrayContaining(['確認待ち', ' · 30分', 'claude', '質問']))
    expect(texts().join(' ')).not.toMatch(/orca/i)
  })

  it('says a worker waiting on the person waits', async () => {
    await act(async () => {
      tree = create(<Bar thread={chat([worker('a', { state: 'needs-you', title: '料金' })])} />)
    })
    expect(texts()).toEqual(expect.arrayContaining(['ワーカー確認待ち', ' · 料金']))
  })
})

describe('workers across the demo', () => {
  function shell(initialBotId: string, initialView: 'chat' | 'list') {
    return (
      <PodChatShell
        facade={createMockPodChat({ streamDelayMs: 0 })}
        initialBotId={initialBotId}
        initialView={initialView}
        initialPinnedIds={POD_DEMO_PINNED_IDS}
        insets={{ top: 0, bottom: 0 }}
        mode="light"
        followingSystem
        onMode={ignore}
        onPairScan={ignore}
        onPairPaste={ignore}
      />
    )
  }

  it('lights a quiet bot whose workers are at work, and finds it under 実行中', async () => {
    await act(async () => {
      tree = create(shell('triage', 'list'))
    })
    const triage = tree?.root.findAllByProps({ testID: 'pod-bot-workers-triage' })[0]
    expect(triage?.props.children).toBe(
      'ワーカー実行中: 受信箱の仕分けルールを更新して、未分類のメールを振り分け直す'
    )
    expect(pressable('pod-bot-row-triage')?.props.accessibilityLabel).toContain(
      'ワーカー 1 件実行中'
    )
    // Release Manager sits on the stage: its tile carries the count of its workers.
    const tile = pressable('pod-pinned-release')
    expect(tile?.props.accessibilityLabel).toContain('ワーカー 2 件実行中')
    expect(tile?.findAllByProps({ testID: 'pod-glyph-workers' }).length).toBeGreaterThan(0)
    await press('pod-search-open')
    // Ops Watch replies; Release Manager and Inbox Triage have workers out: three bots, once each.
    expect(pressable('pod-filter-working')?.props.accessibilityLabel).toBe('実行中 3')
    await press('pod-filter-working')
    const rows = (tree?.root.findAllByType(Pressable) ?? [])
      .map((node) => String(node.props.testID ?? ''))
      .filter((id) => id.startsWith('pod-bot-row-'))
    expect(rows.sort()).toEqual(['pod-bot-row-ops', 'pod-bot-row-release', 'pod-bot-row-triage'])
  })

  it('marks the chat tab and the history row, and shows the bar in the chat', async () => {
    await act(async () => {
      tree = create(shell('release', 'chat'))
    })
    expect(shown('pod-quick-workers-release:handoff')).toBe(true)
    expect(pressable('pod-quick-release:handoff')?.props.accessibilityLabel).toBe(
      'ワーカーへの引き継ぎ確認、ワーカー 2 件実行中'
    )
    expect(shown('pod-worker-bar')).toBe(false)
    await press('pod-quick-all')
    expect(shown('pod-thread-workers-release:handoff')).toBe(true)
    expect(texts()).toContain('ワーカー実行中（2件）')
    await press('pod-thread-release:handoff')
    expect(shown('pod-worker-bar')).toBe(true)
    expect(texts()).toContain('ワーカー 2件が実行中')
    await press('pod-worker-bar-toggle')
    expect(shown('pod-worker-row-release-e2e')).toBe(true)
    expect(shown('pod-worker-row-release-notes')).toBe(true)
    expect(texts().join(' ')).not.toMatch(/orca/i)
  })
})
