// Hands-free and the reply speakers through the real chat: the RPC adapter's transcript stream,
// usePodTranscript and usePodSpeechChat, as the screen mounts them. A long turn's record falls off
// the host's re-read page (the journal's last 75 items, with `latestTurn` naming the newest turn of
// the whole journal), so only what the chat saw of that turn tells its progress from an answer.
import { useMemo } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it } from 'vitest'
import {
  AGENT_SESSION_INITIAL_HISTORY_LIMIT,
  type AgentSessionHistoryPage,
  type AgentSessionSubscribeEvent
} from '../../../../src/shared/agent-session/agent-session-wire'
import { latestStructuredAgentSessionTurn } from '../../../../src/shared/agent-session/view/structured-agent-session-live-turn'
import type {
  AgentJournalItemBody,
  AgentJournalRenderItem
} from '../../../../src/shared/agent-session/journal/agent-session-journal-types'
import { fakeRpcClient } from '../adapters/pod-fake-rpc-client.test-fixture'
import { createRpcPodChat } from '../adapters/rpc-pod-chat'
import { podTimeline } from '../core/pod-timeline'
import type { PodSpeechSession, PodSpeechState } from '../speech/pod-speech-session'
import { PodSpeechProvider } from './pod-speech-context'
import { usePodTranscript } from './use-pod-chat-data'
import { usePodSpeechChat, usePodSpeechTurns } from './use-pod-speech-chat'

type Scope = AgentJournalRenderItem['turnScope']
type Lifecycle = Omit<Extract<AgentJournalItemBody, { kind: 'turn' }>, 'kind' | 'turnId'>

const CHAT = 'chat-1'
const DAY_END = new Date(2026, 11, 21, 23, 59).getTime()
const NEXT_DAY = new Date(2026, 11, 22, 0, 0).getTime()
const ignore = () => {}
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0))
const HELD = { ok: true, replayed: false, fence: 1, cursor: { epoch: 'e', sequence: 1 }, value: {} }
const HANDSFREE: PodSpeechState = {
  handsfree: true,
  model: 'ready',
  progress: null,
  current: null,
  failure: null
}

const entry = (
  itemId: string,
  sequence: number,
  body: AgentJournalItemBody,
  options: { revision?: number; scope?: Scope } = {}
): AgentJournalRenderItem => ({
  itemId,
  revision: options.revision ?? 1,
  sequence,
  observedAt: DAY_END - 60_000 + sequence,
  body,
  turnScope: options.scope
})
const say = (role: 'user' | 'assistant', text: string): AgentJournalItemBody => ({
  kind: 'message',
  role,
  blocks: [{ type: 'text', text }]
})
const turn = (id: string, lifecycle: Lifecycle): AgentJournalItemBody => ({
  kind: 'turn',
  turnId: id,
  ...lifecycle
})
const RUNNING: Lifecycle = { state: 'running' }
const SUCCESS: Lifecycle = { state: 'completed', outcome: 'success' }
const inTurn = (turnItemId: string): Scope => ({ kind: 'turn', turnItemId })
const UNKNOWN: Scope = { kind: 'unknown' }
const named = (scope: Scope) => (scope === UNKNOWN ? 'unknown' : 'to their turn')
const tools = (from: number, count: number) =>
  Array.from({ length: count }, (_, index) =>
    entry(`s${from + index}`, from + index, { kind: 'status', text: 'ツールを実行しました。' })
  )

// The host's frames for a journal (every item at its latest revision, by sequence), as
// buildAgentSessionHistoryPage reads its tail.
const CURSOR = { epoch: 'e', sequence: 0 }
const page = (journal: AgentJournalRenderItem[]): AgentSessionHistoryPage => {
  const items = journal.slice(-AGENT_SESSION_INITIAL_HISTORY_LIMIT)
  return {
    sessionId: CHAT,
    epoch: 'e',
    direction: 'tail',
    items,
    removedItemIds: [],
    submissions: [],
    window: { oldest: null, newest: null, nextCursor: CURSOR },
    hasOlder: items.length < journal.length,
    hasNewer: false,
    latestTurn: latestStructuredAgentSessionTurn(journal)
  }
}
const snapshot = (journal: AgentJournalRenderItem[]): AgentSessionSubscribeEvent => ({
  type: 'snapshot',
  sessionId: CHAT,
  fence: 1,
  page: page(journal)
})
const reset = (journal: AgentJournalRenderItem[]): AgentSessionSubscribeEvent => ({
  type: 'reset',
  sessionId: CHAT,
  reset: 'journal_gap',
  fence: 1,
  page: page(journal)
})
const batch = (
  items: AgentJournalRenderItem[],
  journal: AgentJournalRenderItem[]
): AgentSessionSubscribeEvent => ({
  type: 'batch',
  sessionId: CHAT,
  fence: 1,
  batch: { cursor: CURSOR, items, removedItemIds: [], submissions: [] },
  latestTurn: latestStructuredAgentSessionTurn(journal)
})
const REREAD = { snapshot, reset }

let tree: ReactTestRenderer | undefined
afterEach(() => {
  act(() => tree?.unmount())
  tree = undefined
})

type Seen = { read: string[]; speakers: string[][] }

/** The open chat on a phone with hands-free on: each host frame on its stream gives what hands-free
 *  read in that update and the rows each reply speaker would read. `reopen` opens the chat's stream
 *  again, as after a failed read or to settle an answer. */
async function openChat(): Promise<{
  apply: (event: AgentSessionSubscribeEvent) => Promise<Seen>
  reopen: () => Promise<void>
}> {
  const { client, streams } = fakeRpcClient({
    'agentSession.hold': () => HELD,
    'agentSession.release': () => HELD
  })
  const pod = createRpcPodChat({ client, host: { id: 'h', name: 'desk' } })
  const read: string[] = []
  const session: PodSpeechSession = {
    getState: () => HANDSFREE,
    subscribe: () => ignore,
    setHandsfree: ignore,
    setChat: ignore,
    speak: (_key, text, source) => {
      if (source === 'auto') {
        read.push(text)
      }
    },
    stop: ignore,
    retry: ignore,
    dismissFailure: ignore,
    dispose: ignore
  }
  let speakers: string[][] = []
  let reload = ignore
  function Screen() {
    const { transcript, read: transcriptRead, reload: reopen } = usePodTranscript(pod, 'b1', CHAT)
    reload = reopen
    usePodSpeechChat(CHAT, { transcript, transcriptRead })
    const messages = transcript?.messages
    const entries = useMemo(() => podTimeline(messages ?? [], NEXT_DAY), [messages])
    const turns = usePodSpeechTurns(entries, transcript?.replying ?? false, transcript?.replyTurns)
    speakers = [...turns.values()].map((each) => each.rows.map((row) => row.text))
    return null
  }
  await act(async () => {
    tree = create(
      <PodSpeechProvider value={{ session }}>
        <Screen />
      </PodSpeechProvider>
    )
  })
  await act(flush)
  expect(streams).toHaveLength(1)
  return {
    apply: async (event) => {
      const before = read.length
      await act(async () => streams.at(-1)?.(JSON.parse(JSON.stringify(event))))
      return { read: read.slice(before), speakers }
    },
    reopen: async () => {
      const opened = streams.length
      await act(async () => reload())
      await act(flush)
      expect(streams).toHaveLength(opened + 1)
    }
  }
}
type Apply = Awaited<ReturnType<typeof openChat>>['apply']

const PAST = [
  entry('u0', 1, say('user', '昨日の件は？')),
  entry('t0', 2, turn('t0', SUCCESS)),
  entry('a0', 3, say('assistant', '片付きました。'), { scope: inTurn('t0') })
]
const ASK = entry('u1', 4, say('user', '天気は？'))
const T1 = entry('t1', 5, turn('t1', RUNNING))
const ASKED = [...PAST, ASK, T1]
const DONE_BEFORE = [['片付きました。']]
const ended = (lifecycle: Lifecycle) => entry('t1', 5, turn('t1', lifecycle), { revision: 2 })

for (const scope of [inTurn('t1'), UNKNOWN]) {
  // Its answer comes in an update of its own, and the end in the next one, with the same fence:
  // neither changes whether the chat is replying (the turn's record is off the page), nor a row.
  describe(`a running turn whose record is off the page, rows scoped ${named(scope)}`, () => {
    const progress = entry('p1', 6, say('assistant', '調べています。'), { scope })
    const asked = [...ASKED, progress, ...tools(7, 74)]
    const answer = entry('a1', 81, say('assistant', '晴れです。'), { scope })
    const done = [...PAST, ASK, ended(SUCCESS), progress, ...tools(7, 74), answer]
    const ENDS: Record<string, AgentJournalRenderItem[]> = {
      'a status row': tools(82, 1),
      'its record, revised': [ended(SUCCESS)],
      'no row': []
    }
    for (const [how, rows] of Object.entries(ENDS)) {
      it(`reads the answer once when the end comes with ${how}, and gives the turn a speaker`, async () => {
        const { apply } = await openChat()
        const onPage = page(asked).items
        expect([onPage[0]?.itemId, onPage.some((item) => item.itemId === 't1')]).toEqual([
          'p1',
          false
        ])
        expect(await apply(snapshot(asked))).toEqual({ read: [], speakers: [] })
        expect(await apply(batch([answer], [...asked, answer]))).toEqual({
          read: [],
          speakers: []
        })
        const spoken = [['調べています。', '晴れです。']]
        expect(await apply(batch(rows, [...done, ...rows]))).toEqual({
          read: ['晴れです。'],
          speakers: spoken
        })
        const later = tools(83, 1)
        expect(await apply(batch(later, [...done, ...rows, ...later]))).toEqual({
          read: [],
          speakers: spoken
        })
      })
    }
  })

  // While the phone is away the turn stops short and the next question is answered; the chat then
  // reads the journal again, which leaves the turn's record off its page and names the next turn.
  describe(`a turn the chat saw running, re-read after the next turn, rows scoped ${named(scope)}`, () => {
    const progress = entry('p1', 80, say('assistant', '調べています。'), { scope })
    const working = [...ASKED, ...tools(6, 74), progress]
    const next = scope === UNKNOWN ? UNKNOWN : inTurn('t2')
    const after = [
      ...PAST,
      ASK,
      ended({ state: 'interrupted' }),
      ...tools(6, 74),
      progress,
      entry('u2', 81, say('user', '明日は？')),
      entry('t2', 82, turn('t2', SUCCESS), { revision: 2 }),
      entry('a2', 83, say('assistant', '晴れです。'), { scope: next })
    ]
    const OPENED = {
      'opened live': async (apply: Apply) => {
        expect(await apply(snapshot(ASKED))).toEqual({ read: [], speakers: DONE_BEFORE })
        const ran = [...ASKED, ...tools(6, 74)]
        expect(await apply(batch(tools(6, 74), ran))).toEqual({ read: [], speakers: DONE_BEFORE })
        expect(await apply(batch([progress], working))).toEqual({
          read: [],
          speakers: DONE_BEFORE
        })
      },
      'opened on a re-read': async (apply: Apply) => {
        expect(page(working).items.some((item) => item.itemId === 't1')).toBe(false)
        expect(await apply(snapshot(working))).toEqual({ read: [], speakers: [] })
      }
    }
    for (const [opened, open] of Object.entries(OPENED)) {
      for (const [frame, reread] of Object.entries(REREAD)) {
        it(`reads nothing of its progress and gives it no speaker, ${opened}, on a ${frame}`, async () => {
          const { apply } = await openChat()
          await open(apply)
          const onPage = page(after).items
          expect([onPage.some((item) => item.itemId === 'p1'), onPage.at(-1)?.itemId]).toEqual([
            true,
            'a2'
          ])
          expect(onPage.some((item) => item.itemId === 't1')).toBe(false)
          expect(await apply(reread(after))).toEqual({ read: [], speakers: [['晴れです。']] })
          const u3 = entry('u3', 84, say('user', 'ありがとう'))
          const t3 = entry('t3', 85, turn('t3', RUNNING))
          const asking = [...after, u3, t3]
          expect(await apply(batch([u3, t3], asking))).toEqual({
            read: [],
            speakers: [['晴れです。']]
          })
          const scope3 = scope === UNKNOWN ? UNKNOWN : inTurn('t3')
          const a3 = entry('a3', 86, say('assistant', 'どういたしまして。'), { scope: scope3 })
          const t3done = entry('t3', 85, turn('t3', SUCCESS), { revision: 2 })
          expect(await apply(batch([a3, t3done], [...after, u3, t3done, a3]))).toEqual({
            read: ['どういたしまして。'],
            speakers: [['晴れです。'], ['どういたしまして。']]
          })
        })
      }
      it(`reads nothing of its progress and gives it no speaker, ${opened}, when the chat opens its stream again`, async () => {
        const { apply, reopen } = await openChat()
        await open(apply)
        await reopen()
        expect(await apply(snapshot(after))).toEqual({ read: [], speakers: [['晴れです。']] })
      })
    }
  })

  // The host tells the end on an update that carries a status row (or none), so the turn's record
  // never reaches the chat; the next turn's rows then replace `latestTurn`.
  describe(`a turn whose interruption the chat heard off its page, rows scoped ${named(scope)}`, () => {
    const progress = entry('p1', 80, say('assistant', '調べています。'), { scope })
    const working = [...ASKED, ...tools(6, 74), progress]
    const stopped = [...PAST, ASK, ended({ state: 'interrupted' }), ...tools(6, 74), progress]
    const next = scope === UNKNOWN ? UNKNOWN : inTurn('t2')
    const ENDS: Record<string, AgentJournalRenderItem[]> = {
      'a status row': tools(81, 1),
      'no row': []
    }
    for (const [how, rows] of Object.entries(ENDS)) {
      it(`keeps its progress unread and without a speaker when the end comes with ${how}, and after the next turn`, async () => {
        const { apply } = await openChat()
        expect(await apply(snapshot(working))).toEqual({ read: [], speakers: [] })
        const heard = [...stopped, ...rows]
        expect(await apply(batch(rows, heard))).toEqual({ read: [], speakers: [] })
        const u2 = entry('u2', 90, say('user', '明日は？'))
        const t2 = entry('t2', 91, turn('t2', RUNNING))
        expect(await apply(batch([u2, t2], [...heard, u2, t2]))).toEqual({
          read: [],
          speakers: []
        })
        const a2 = entry('a2', 92, say('assistant', '晴れです。'), { scope: next })
        const t2done = entry('t2', 91, turn('t2', SUCCESS), { revision: 2 })
        const answered = [...heard, u2, t2done, a2]
        expect(await apply(batch([a2, t2done], answered))).toEqual({
          read: ['晴れです。'],
          speakers: [['晴れです。']]
        })
        for (const reread of Object.values(REREAD)) {
          expect(await apply(reread(answered))).toEqual({ read: [], speakers: [['晴れです。']] })
        }
      })
    }
  })

  // A chat opened on history it never saw running: what the page holds is judged as before.
  it(`keeps a speaker on a long finished turn of a chat it opens, rows scoped ${named(scope)}`, async () => {
    const progress = entry('p1', 80, say('assistant', '調べています。'), { scope })
    const next = scope === UNKNOWN ? UNKNOWN : inTurn('t2')
    const history = [
      ...PAST,
      ASK,
      ended(SUCCESS),
      ...tools(6, 74),
      progress,
      entry('u2', 81, say('user', '明日は？')),
      entry('t2', 82, turn('t2', SUCCESS), { revision: 2 }),
      entry('a2', 83, say('assistant', '晴れです。'), { scope: next })
    ]
    const { apply } = await openChat()
    expect(await apply(snapshot(history))).toEqual({
      read: [],
      speakers: [['調べています。'], ['晴れです。']]
    })
  })
}
