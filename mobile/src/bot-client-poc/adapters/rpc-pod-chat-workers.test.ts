import { describe, expect, it } from 'vitest'
import type { BotChatTreeWorker } from '../../../../src/shared/bots/bot-chat-tree'
import type { PodBotNotice } from '../core/pod-chat-facade'
import { fakeRpcClient as fakeClient } from './pod-fake-rpc-client.test-fixture'
import { createRpcPodChat } from './rpc-pod-chat'
import { podThreadWorkersFromChat } from './rpc-pod-chat-lists'

const bot = (id: string) => ({
  id,
  name: id,
  folder: id,
  folderWorkspaceId: `ws-${id}`,
  agent: 'claude',
  paused: false,
  avatar: null,
  notifications: { needsPermission: false, taskComplete: false, couldNotFinish: false },
  members: [],
  slack: null,
  linear: null,
  github: null,
  google: false,
  chatSessionId: `${id}-home`
})

const chat = (chatId: string, extra: Record<string, unknown> = {}) => ({
  chatId,
  title: chatId,
  origin: 'side',
  live: 'idle',
  lastActiveAt: 100,
  unread: false,
  closed: false,
  tab: false,
  running: [],
  runningTotal: 0,
  finished: [],
  finishedTotal: 0,
  failedTotal: 0,
  ...extra
})

const wireWorker = (key: string, extra: Record<string, unknown> = {}) => ({
  key,
  title: `task ${key}`,
  state: 'running',
  startedAt: 1_000,
  ...extra
})

const typedWorker = (key: string, extra: Partial<BotChatTreeWorker> = {}): BotChatTreeWorker => ({
  key,
  title: `task ${key}`,
  state: 'running',
  startedAt: 1_000,
  ...extra
})

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

describe("a chat's workers from the chat tree", () => {
  it('keeps what the screens need of each unsettled worker', async () => {
    const { client } = fakeClient({
      'bots.chatTree': () => ({
        chats: [
          chat('b1-home', { origin: 'home', tab: true }),
          chat('side', {
            running: [
              wireWorker('w1', {
                agent: 'codex',
                dispatchId: 'd1',
                host: 'local',
                worktreeId: 'wt',
                summary: 'not kept'
              }),
              wireWorker('w2', {
                state: 'needs-you',
                idle: true,
                waitsOnBackground: true,
                note: 'from-closed-chat'
              }),
              // A newer host's state: the schema drops the row, the total still counts it.
              wireWorker('w3', { state: 'paused-by-future-host' })
            ],
            runningTotal: 3
          })
        ],
        workspaceChats: {}
      })
    })
    const pod = createRpcPodChat({ client, host: { id: 'h', name: 'desk' } })
    const threads = await pod.listThreads('b1')
    const side = threads.find((each) => each.itemsChatId === 'side')
    expect(side?.running).toEqual([
      {
        key: 'w1',
        title: 'task w1',
        state: 'running',
        startedAt: 1_000,
        agent: 'codex',
        dispatchId: 'd1'
      },
      {
        key: 'w2',
        title: 'task w2',
        state: 'needs-you',
        startedAt: 1_000,
        idle: true,
        waitsOnBackground: true,
        note: 'from-closed-chat'
      }
    ])
    expect(side?.runningTotal).toBe(3)
    // A chat with no workers carries none.
    const home = threads.find((each) => each.home)
    expect(home).not.toHaveProperty('running')
    expect(home).not.toHaveProperty('runningTotal')
  })

  it('never counts fewer workers than the host does, nor more than it sent', () => {
    expect(
      podThreadWorkersFromChat({ running: [typedWorker('a'), typedWorker('b')], runningTotal: 0 })
    ).toMatchObject({ runningTotal: 2 })
    expect(podThreadWorkersFromChat({ running: [typedWorker('')], runningTotal: 1 })).toEqual({
      running: [],
      runningTotal: 1
    })
    expect(podThreadWorkersFromChat({ running: [], runningTotal: 0 })).toEqual({})
  })

  it("sums each bot's workers on the list, with the newest task at work", async () => {
    const { client } = fakeClient({
      'bots.list': () => ({
        bots: [bot('b1'), bot('b2')],
        botsEnabled: true,
        hideBotCreatedWorkspaces: false,
        needsYou: {}
      }),
      'bots.chatTree': (params) =>
        (params as { botId: string }).botId === 'b1'
          ? {
              chats: [
                chat('b1-home', {
                  origin: 'home',
                  live: 'idle',
                  running: [wireWorker('old', { title: '古い', startedAt: 10 })],
                  runningTotal: 1
                }),
                chat('b1-side', {
                  running: [
                    wireWorker('new', { title: '新しい', startedAt: 20 }),
                    wireWorker('ask', { state: 'needs-you', startedAt: 30 })
                  ],
                  runningTotal: 2
                })
              ],
              workspaceChats: {}
            }
          : { chats: [chat('b2-home', { origin: 'home' })], workspaceChats: {} }
    })
    const pod = createRpcPodChat({ client, host: { id: 'h', name: 'desk' } })
    const [b1, b2] = await pod.listBots()
    expect(b1).toMatchObject({
      working: false,
      runningWorkerCount: 2,
      unsettledWorkerCount: 3,
      runningWorkerTitle: '新しい'
    })
    // The side chat's tab is closed, but its workers keep it open.
    expect(b1?.chatIds?.open).toEqual(['b1-home', 'b1-side'])
    expect(b2).toMatchObject({ runningWorkerCount: 0, unsettledWorkerCount: 0 })
  })
})

it('publishes only successful chat trees and leaves the selected tree to its own reader', async () => {
  const { client, calls } = fakeClient({
    'bots.list': () => ({
      bots: [bot('selected'), bot('failed'), bot('empty')],
      botsEnabled: true,
      hideBotCreatedWorkspaces: false,
      needsYou: { failed: 2 }
    }),
    'bots.chatTree': (params) => {
      if (params && typeof params === 'object' && 'botId' in params && params.botId === 'failed') {
        throw new Error('Tree read failed')
      }
      return { chats: [], workspaceChats: {} }
    }
  })
  const pod = createRpcPodChat({ client, host: { id: 'h', name: 'desk' } })
  const readIds: string[] = []
  const [selected, failed, empty] = await pod.listBots(undefined, {
    skipTreeBotId: 'selected',
    onTree: (botId) => readIds.push(botId)
  })
  expect(
    calls.filter((call) => call.method === 'bots.chatTree').map((call) => call.params)
  ).toEqual([{ botId: 'failed' }, { botId: 'empty' }])
  expect(readIds).toEqual(['empty'])
  expect(selected?.chatIds).toBeUndefined()
  expect(failed).toMatchObject({ needsYou: 2, working: null })
  expect(failed?.chatIds).toBeUndefined()
  expect(empty).toMatchObject({ chatIds: { open: [], past: [] }, runningWorkerCount: 0 })
})

describe("the host's notices about its bots", () => {
  it('names the bots whose work changed, and passes the stream coming and going', async () => {
    const { client, calls, streams } = fakeClient({})
    const pod = createRpcPodChat({ client, host: { id: 'h', name: 'desk' } })
    const notices: PodBotNotice[] = []
    const stop = pod.subscribeBotChanges?.((notice) => notices.push(notice))
    expect(calls.map((call) => call.method)).toEqual(['runtime.clientEvents.subscribe'])
    const push = streams[0]!
    push({ type: 'ready', subscriptionId: 's1' })
    push({ type: 'botsChanged', botIds: ['b1'], kinds: ['workers'] })
    push({ type: 'botsChanged', botIds: ['b2'], kinds: ['settings'] })
    push({ type: 'botsChanged' })
    push({
      type: 'botsChanged',
      botIds: ['b1', 'b2'],
      kinds: ['workers', 'automations'],
      kindBots: { workers: ['b2'] }
    })
    push({ type: 'reposChanged' })
    push({ type: 'end' })
    await flush()
    expect(notices).toEqual([
      { kind: 'ready', replayed: false },
      { kind: 'changed', botIds: ['b1'] },
      { kind: 'changed', botIds: null },
      { kind: 'changed', botIds: null },
      { kind: 'lost' }
    ])
    stop?.()
    await flush()
    push({ type: 'botsChanged', botIds: ['b1'], kinds: ['workers'] })
    expect(notices).toHaveLength(5)
  })
})
