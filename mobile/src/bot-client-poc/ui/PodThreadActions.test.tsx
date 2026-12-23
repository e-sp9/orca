// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { Pressable, Text, TextInput } from 'react-native'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMockPodChat } from '../adapters/mock-pod-chat'
import type { PodBotNotice, PodChatFacade } from '../core/pod-chat-facade'
import type { PodThread, PodThreadDeletion } from '../core/pod-chat-model'
import { PodChatShell } from './PodChatShell'
import { PodThreadActionSheet } from './PodThreadActionSheet'
import { podThreadDeletion } from '../adapters/rpc-pod-chat-sessions'
import { AGENT_SESSION_PHONE_DELETE_RUNTIME_CAPABILITY } from '../../../../src/shared/agent-session/chat-deletion/orca-chat-delete'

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

const ignore = () => {}
let tree: ReactTestRenderer | undefined

afterEach(async () => {
  await act(async () => tree?.unmount())
  tree = undefined
  dimensions.width = 390
})

function shell(
  facade: PodChatFacade,
  initialBotId: string,
  initialView: 'chat' | 'list',
  deletion?: PodThreadDeletion
) {
  return (
    <PodChatShell
      facade={facade}
      initialBotId={initialBotId}
      initialView={initialView}
      deleteAvailability={deletion}
      insets={{ top: 0, bottom: 0 }}
      mode="light"
      followingSystem
      onMode={ignore}
      onPairScan={ignore}
      onPairPaste={ignore}
    />
  )
}

async function render(
  facade: PodChatFacade,
  initialBotId: string,
  initialView: 'chat' | 'list' = 'chat'
) {
  await act(async () => {
    tree = create(shell(facade, initialBotId, initialView))
  })
}

function pressable(testID: string): ReactTestInstance | undefined {
  return tree?.root.findAllByType(Pressable).find((node) => node.props.testID === testID)
}

function shown(testID: string): boolean {
  return (tree?.root.findAllByProps({ testID }).length ?? 0) > 0
}

async function press(testID: string, how: 'press' | 'long' = 'press') {
  const button = pressable(testID)
  if (!button) {
    throw new Error(`Missing ${testID}`)
  }
  await act(async () => {
    const handler = how === 'long' ? button.props.onLongPress : button.props.onPress
    handler({ nativeEvent: {}, currentTarget: null })
  })
}

/** Opens the chat's … menu and lays it out, as a screen would before its rows draw. */
async function openMenu() {
  await press('pod-chat-menu')
  const popover = tree?.root
    .findAllByProps({ testID: 'pod-chat-popover' })
    .find((node) => typeof node.props.onLayout === 'function')
  await act(async () =>
    popover?.props.onLayout({ nativeEvent: { layout: { width: 390, height: 844 } } })
  )
}

function texts(): string[] {
  return (tree?.root.findAllByType(Text) ?? []).flatMap((node) => {
    const children: unknown[] = [node.props.children].flat()
    return [
      children.filter((child) => typeof child === 'string' || typeof child === 'number').join('')
    ]
  })
}

function quickIds(): string[] {
  return (tree?.root.findAllByType(Pressable) ?? [])
    .map((node) => String(node.props.testID ?? ''))
    .filter((id) => id.startsWith('pod-quick-') && id.includes(':'))
}

function selectedQuick(): string | undefined {
  return (tree?.root.findAllByType(Pressable) ?? []).find(
    (node) =>
      String(node.props.testID ?? '').startsWith('pod-quick-') &&
      node.props.accessibilityState?.selected === true
  )?.props.testID
}

describe('the bot list counts only open chats', () => {
  it('badges a bot only for chats open beyond Home', async () => {
    dimensions.width = 390
    await render(createMockPodChat({ streamDelayMs: 0 }), 'release', 'list')
    const label = (id: string) => String(pressable(`pod-bot-row-${id}`)?.props.accessibilityLabel)
    // Release: Home, two desktop tabs and a chat whose workers are out; its past runs and ended
    // chat don't count.
    expect(label('release')).toContain('4 チャット')
    // Inbox Triage: Home and one desktop tab, twelve finished runs and a mail chat in the history.
    expect(label('triage')).toContain('2 チャット')
    // Research has only history beside Home: no count at all.
    expect(label('research')).not.toContain('チャット')
  })
})

describe('tidying chats from a long press', () => {
  it('moves Web focus to Cancel on confirmation and back to Delete after canceling', async () => {
    const mock = createMockPodChat()
    const bot = (await mock.listBots()).find((entry) => entry.id === 'release')!
    const thread = (await mock.listThreads(bot.id)).find(
      (entry) => entry.itemsChatId === 'release:t2'
    )!
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    const button = (action: string) =>
      container.querySelector<HTMLElement>(`[data-testid="pod-thread-actions-${action}"]`)!
    const click = (target: HTMLElement) =>
      act(async () => {
        target.focus()
        target.click()
      })
    try {
      await act(async () =>
        root.render(
          <PodThreadActionSheet
            bot={bot}
            target={{ botId: bot.id, thread, shelf: 'open', closable: true }}
            needs={0}
            now={thread.lastActiveAt}
            deletion="available"
            creatingThread={false}
            topInset={0}
            bottomInset={0}
            origin={null}
            onClose={ignore}
            onCloseTab={async () => {}}
            onHide={ignore}
            onUnhide={ignore}
            onDelete={async () => null}
            onNewThread={ignore}
            onOpenHistory={ignore}
          />
        )
      )

      await click(button('delete'))
      const cancel = button('cancel')
      expect.soft(document.activeElement?.getAttribute('data-testid')).toBe(cancel.dataset.testid)

      await click(cancel)
      expect(document.activeElement?.getAttribute('data-testid')).toBe(
        button('delete').dataset.testid
      )
    } finally {
      await act(async () => root.unmount())
      container.remove()
    }
  })

  it("deletes a tab's chat in two taps and moves to Home when it was the chat shown", async () => {
    const mock = createMockPodChat({ streamDelayMs: 0 })
    const deleted: string[] = []
    // A read that left before the delete still lists the chat: it must not come back.
    let stale: PodThread[] | null = null
    const facade: PodChatFacade = {
      ...mock,
      listThreads: async (botId, signal) => {
        const fresh = await mock.listThreads(botId, signal)
        if (stale && botId === 'release') {
          const old = stale
          stale = null
          return old
        }
        return fresh
      },
      deleteThread: async (id) => {
        stale = await mock.listThreads('release')
        deleted.push(id)
        return mock.deleteThread?.(id) ?? { outcome: 'deleted' }
      }
    }
    await render(facade, 'release')
    expect(quickIds()).toEqual([
      'pod-quick-release:home',
      'pod-quick-release:notes',
      'pod-quick-release:handoff',
      'pod-quick-release:t2'
    ])
    await press('pod-quick-release:t2')
    expect(selectedQuick()).toBe('pod-quick-release:t2')
    await press('pod-quick-release:t2', 'long')
    expect(shown('pod-sheet-thread-actions')).toBe(true)
    expect(texts()).toContain('接続先のデスクトップからも削除します')
    expect(texts().join(' ')).not.toMatch(/\bOrca\b/i)
    expect(texts()).toContain('タブから閉じる')
    expect(texts()).toContain('一覧から非表示')
    await press('pod-thread-actions-delete')
    expect(shown('pod-thread-actions-confirm')).toBe(true)
    expect(deleted).toEqual([])
    await press('pod-thread-actions-delete-confirm')
    expect(deleted).toEqual(['release:t2'])
    expect(shown('pod-sheet-thread-actions')).toBe(false)
    expect(selectedQuick()).toBe('pod-quick-release:home')
    expect(quickIds()).not.toContain('pod-quick-release:t2')
    expect(texts()).toContain('チャットを削除しました')
    // The stale read arrives: the chat stays gone.
    await openMenu()
    await press('pod-chat-popover-refresh')
    expect(quickIds()).not.toContain('pod-quick-release:t2')
    expect(selectedQuick()).toBe('pod-quick-release:home')
  })

  it('shows Home its note instead of a delete, with a new chat and the history in reach', async () => {
    await render(createMockPodChat({ streamDelayMs: 0 }), 'release')
    await press('pod-quick-release:home', 'long')
    expect(shown('pod-thread-actions-home')).toBe(true)
    expect(pressable('pod-thread-actions-delete')).toBeUndefined()
    expect(pressable('pod-thread-actions-hide')).toBeUndefined()
    await press('pod-thread-actions-history')
    expect(shown('pod-sheet-thread-actions')).toBe(false)
    expect(shown('pod-sheet-threads')).toBe(true)
  })

  it('says why the host refused, and keeps the chat where it was', async () => {
    await render(createMockPodChat({ streamDelayMs: 0 }), 'release')
    await press('pod-quick-all')
    // Its tab closed on the desktop, but its two workers are out: it stays among the open chats.
    expect(pressable('pod-thread-release:handoff')).toBeDefined()
    await press('pod-thread-more-release:handoff')
    expect(texts()).toContain('実行中のワーカーが 2 件あります')
    expect(texts()).toContain('ワーカーが終わるまでは削除できない場合があります')
    await press('pod-thread-actions-delete')
    await press('pod-thread-actions-delete-confirm')
    expect(texts()).toContain('このチャットの結果を待っている作業があるため、まだ削除できません')
    expect(shown('pod-sheet-thread-actions')).toBe(true)
    await press('pod-sheet-thread-actions-close')
    expect(pressable('pod-thread-release:handoff')).toBeDefined()
    expect(pressable('pod-thread-filter-hidden')).toBeUndefined()
  })

  it('closes a desktop tab from the chat menu, keeping the conversation in the history', async () => {
    const mock = createMockPodChat({ streamDelayMs: 0 })
    const closed: string[] = []
    const facade: PodChatFacade = {
      ...mock,
      closeThreadTab: async (chatId) => {
        closed.push(chatId)
        await mock.closeThreadTab?.(chatId)
      }
    }
    await render(facade, 'triage')
    await press('pod-quick-triage:followup')
    await openMenu()
    await press('pod-chat-popover-organize')
    await press('pod-thread-actions-close-tab')
    expect(closed).toEqual(['triage:followup'])
    await openMenu()
    expect(pressable('pod-chat-popover-organize')).toBeUndefined()
    await press('pod-chat-popover-threads')
    await press('pod-thread-filter-past')
    expect(pressable('pod-thread-triage:followup')).toBeDefined()
  })

  it("settles an unselected bot's tab by its stable id while that bot's fresh tree is pending", async () => {
    dimensions.width = 840
    const mock = createMockPodChat()
    let readClosedTree: ((threads: PodThread[]) => void) | undefined
    let closed = false
    const facade: PodChatFacade = {
      ...mock,
      listThreads: async (botId, signal) => {
        if (botId === 'triage' && closed) {
          return new Promise((resolve) => {
            readClosedTree = resolve
          })
        }
        return mock.listThreads(botId, signal)
      },
      closeThreadTab: async (chatId) => {
        await mock.closeThreadTab?.(chatId)
        closed = true
      }
    }
    await render(facade, 'release')
    await press('pod-bot-row-triage', 'long')
    await press('pod-bot-actions-threads')
    await press('pod-thread-more-triage:followup')
    await press('pod-thread-actions-close-tab')
    expect(readClosedTree).toBeDefined()
    expect(pressable('pod-thread-triage:followup')).toBeUndefined()
    expect(texts()).toContain('開いている (1)')
    expect(pressable('pod-bot-row-triage')?.props.accessibilityLabel).not.toContain('チャット')
    await press('pod-thread-filter-past')
    expect(pressable('pod-thread-triage:followup')).toBeDefined()
    expect(selectedQuick()).toBe('pod-quick-release:home')
    const fresh = await mock.listThreads('triage')
    await act(async () => readClosedTree?.(fresh))
    expect(pressable('pod-thread-triage:followup')).toBeDefined()
  })

  it('keeps the current tab and selection if the host refuses the close', async () => {
    const mock = createMockPodChat()
    let rejectClose: ((error: Error) => void) | undefined
    await render(
      {
        ...mock,
        closeThreadTab: () =>
          new Promise((_resolve, reject) => {
            rejectClose = reject
          })
      },
      'triage'
    )
    await press('pod-quick-triage:followup')
    await press('pod-quick-triage:followup', 'long')
    await press('pod-thread-actions-close-tab')
    expect(selectedQuick()).toBe('pod-quick-triage:followup')
    expect(texts()).not.toContain('タブを閉じました')
    await act(async () => rejectClose?.(new Error('disconnected')))
    expect(texts()).toContain('デスクトップのタブを閉じられませんでした')
    expect(selectedQuick()).toBe('pod-quick-triage:followup')
    expect(pressable('pod-thread-actions-close-tab')?.props.disabled).toBe(false)
  })

  it('updates worker safety copy in the same tidy sheet as the thread starts and settles', async () => {
    const mock = createMockPodChat()
    let listener: ((notice: PodBotNotice) => void) | undefined
    let running = false
    const facade: PodChatFacade = {
      ...mock,
      subscribeBotChanges: (onNotice) => {
        listener = onNotice
        return () => {
          listener = undefined
        }
      },
      async listThreads(botId, signal) {
        const threads = await mock.listThreads(botId, signal)
        return threads.map((thread) =>
          thread.itemsChatId === 'triage:followup' && running
            ? {
                ...thread,
                running: [{ key: 'side', title: '新規仕分け', state: 'running', startedAt: 1 }],
                runningTotal: 1
              }
            : thread
        )
      }
    }
    await render(facade, 'triage')
    await press('pod-quick-triage:followup', 'long')
    expect(shown('pod-thread-actions-workers')).toBe(false)
    expect(texts()).toContain('接続先のデスクトップからも削除します')
    vi.useFakeTimers()
    try {
      for (const change of [true, false]) {
        running = change
        await act(async () => {
          listener?.({ kind: 'changed', botIds: ['triage'] })
          await vi.advanceTimersByTimeAsync(1_000)
        })
        expect(shown('pod-sheet-thread-actions')).toBe(true)
        expect(shown('pod-thread-actions-workers')).toBe(change)
        expect(texts()).toContain(
          change
            ? 'ワーカーが終わるまでは削除できない場合があります'
            : '接続先のデスクトップからも削除します'
        )
      }
    } finally {
      vi.useRealTimers()
    }
  })

  it('updates deletion while the same sheet stays open across status arrival and disconnect', async () => {
    const mock = createMockPodChat()
    const deleteThread = vi.fn(mock.deleteThread!)
    const facade = { ...mock, deleteThread }
    const update = async (caps: readonly string[], state: 'connected' | 'disconnected') => {
      await act(async () =>
        tree?.update(shell(facade, 'triage', 'chat', podThreadDeletion(caps, state)))
      )
    }
    await render(facade, 'triage')
    await update([], 'connected')
    await press('pod-quick-triage:followup', 'long')
    expect(pressable('pod-thread-actions-delete')?.props.disabled).toBe(true)
    expect(texts()).toContain(
      '接続先はスマホからの削除に対応していません。この端末の一覧からは隠せます'
    )
    const supported = [AGENT_SESSION_PHONE_DELETE_RUNTIME_CAPABILITY]
    await update(supported, 'connected')
    expect(pressable('pod-thread-actions-delete')?.props.disabled).toBe(false)
    await press('pod-thread-actions-delete')
    await update(supported, 'disconnected')
    expect(pressable('pod-thread-actions-delete-confirm')?.props.disabled).toBe(true)
    expect(texts()).toContain(
      'デスクトップに接続していないため削除できません。一覧から非表示にはできます'
    )
    await press('pod-thread-actions-delete-confirm')
    expect(deleteThread).not.toHaveBeenCalled()
    await update(supported, 'connected')
    expect(pressable('pod-thread-actions-delete-confirm')?.props.disabled).toBe(false)
    await press('pod-thread-actions-delete-confirm')
    expect(shown('pod-sheet-thread-actions')).toBe(false)
  })

  it('offers chat creation when there is no current Home or selected chat', async () => {
    const mock = createMockPodChat()
    await render(
      {
        ...mock,
        listBots: async (signal) =>
          (await mock.listBots(signal)).map((bot) =>
            bot.id === 'research' ? { ...bot, homeChatId: null } : bot
          ),
        listThreads: async (botId, signal) =>
          (await mock.listThreads(botId, signal)).filter(
            (thread) => botId !== 'research' || !thread.home
          )
      },
      'research'
    )
    const composer = () =>
      tree?.root.findAllByType(TextInput).find((node) => node.props.testID === 'pod-composer-input')
    expect(composer()?.props.editable).toBe(false)
    expect(texts()).toContain('右上の＋から新しいチャットを開始してください')
    await press('pod-quick-new')
    expect(composer()?.props.editable).toBe(true)
  })

  it('offers no tidy-up for Home in the chat menu', async () => {
    await render(createMockPodChat({ streamDelayMs: 0 }), 'release')
    await openMenu()
    expect(pressable('pod-chat-popover-threads')).toBeDefined()
    expect(pressable('pod-chat-popover-organize')).toBeUndefined()
  })
})

describe('the chat sheet', () => {
  it('opens on the open chats, finds past ones by search and marks them', async () => {
    await render(createMockPodChat({ streamDelayMs: 0 }), 'triage')
    await press('pod-quick-all')
    expect(pressable('pod-thread-filter-open')?.props.accessibilityState.selected).toBe(true)
    expect(texts()).toContain('開いている (2)')
    expect(texts()).toContain('過去の履歴 (13)')
    expect(pressable('pod-thread-triage:run-3')).toBeUndefined()
    const search = tree?.root.findAllByProps({ testID: 'pod-thread-search' })[0]
    await act(async () => search?.props.onChangeText('仕分け run 3'))
    expect(pressable('pod-thread-triage:run-3')).toBeDefined()
    expect(texts()).toContain('定期実行')
  })

  it('hides one chat with an undo, then sweeps the quiet history and brings it back', async () => {
    await render(createMockPodChat({ streamDelayMs: 0 }), 'triage')
    await press('pod-quick-all')
    await press('pod-thread-filter-past')
    await press('pod-thread-triage:run-1', 'long')
    await press('pod-thread-actions-hide')
    expect(pressable('pod-thread-triage:run-1')).toBeUndefined()
    expect(texts()).toContain('非表示 (1)')
    await press('pod-toast-action')
    expect(pressable('pod-thread-triage:run-1')).toBeDefined()
    expect(pressable('pod-thread-filter-hidden')).toBeUndefined()

    expect(texts()).toContain('履歴を非表示 (13件)')
    await press('pod-thread-sweep')
    expect(texts()).toContain('過去の履歴 13 件を非表示にしました')
    expect(pressable('pod-thread-filter-past')).toBeUndefined()
    await press('pod-thread-filter-hidden')
    expect(pressable('pod-thread-triage:run-12')).toBeDefined()
    // Home and the open tab were never part of the sweep.
    await press('pod-thread-filter-open')
    expect(pressable('pod-thread-triage:home')).toBeDefined()
    expect(pressable('pod-thread-triage:followup')).toBeDefined()
    await press('pod-thread-filter-hidden')
    await press('pod-thread-more-triage:run-12')
    await press('pod-thread-actions-unhide')
    expect(pressable('pod-thread-filter-past')).toBeDefined()
  })

  it('keeps the sweep unavailable until per-chat needs are confirmed', async () => {
    const mock = createMockPodChat()
    let finishCounts:
      | ((counts: Awaited<ReturnType<PodChatFacade['listNeedsYou']>>) => void)
      | undefined
    await render(
      {
        ...mock,
        listNeedsYou: () =>
          new Promise((resolve) => {
            finishCounts = resolve
          })
      },
      'triage'
    )
    await press('pod-quick-all')
    await press('pod-thread-filter-past')
    expect(pressable('pod-thread-triage:run-1')).toBeDefined()
    expect(pressable('pod-thread-sweep')).toBeUndefined()
    await act(async () =>
      finishCounts?.([
        {
          itemUid: 'i1',
          itemNumber: 1,
          itemTitle: 'test',
          chat: { id: 'triage:run-1', title: null, gone: false },
          gist: null,
          hasLines: false,
          lastActivityAt: 1
        }
      ])
    )
    expect(pressable('pod-thread-sweep')).toBeDefined()
    await press('pod-thread-sweep')
    expect(texts()).toContain('過去の履歴 12 件を非表示にしました')
    expect(pressable('pod-thread-triage:run-1')).toBeDefined()
  })

  it('opens a past chat as a tab of its own, kept until it is closed', async () => {
    await render(createMockPodChat({ streamDelayMs: 0 }), 'research')
    await openMenu()
    await press('pod-chat-popover-threads')
    await press('pod-thread-filter-past')
    await press('pod-thread-research:run-2')
    expect(selectedQuick()).toBe('pod-quick-research:run-2')
    await press('pod-quick-research:home')
    // Still open: the phone keeps it as a tab.
    expect(quickIds()).toEqual(['pod-quick-research:home', 'pod-quick-research:run-2'])
    await press('pod-quick-research:run-2', 'long')
    await press('pod-thread-actions-close-tab')
  })
})

it('explains where the unanswered item goes on hide and delete', async () => {
  await render(createMockPodChat({ needs: 'elsewhere' }), 'release')
  await press('pod-quick-release:hotfix', 'long')
  expect(texts().join('')).toContain('下の「タブにない Needs you」から回答できます')
  await press('pod-thread-actions-delete')
  expect(texts().join('')).toContain(
    '未回答の Needs you が 1 件あります。削除後も回答でき、Bot の続きは Home に届きます'
  )
  await press('pod-thread-actions-delete-confirm')
  expect(pressable('pod-needs-elsewhere')?.props.accessibilityLabel).toContain('4 件')
  await press('pod-quick-all')
  await press('pod-thread-filter-needs')
  await press('pod-history-elsewhere')
  expect(shown('pod-sheet-needs-elsewhere')).toBe(true)
})
