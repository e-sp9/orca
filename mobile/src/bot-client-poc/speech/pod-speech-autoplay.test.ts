import { describe, expect, it } from 'vitest'
import {
  AGENT_SESSION_INITIAL_HISTORY_LIMIT,
  type AgentSessionLatestTurn,
  type AgentSessionSubscribeEvent
} from '../../../../src/shared/agent-session/agent-session-wire'
import { latestStructuredAgentSessionTurn } from '../../../../src/shared/agent-session/view/structured-agent-session-live-turn'
import type {
  AgentJournalItemBody,
  AgentJournalRenderItem
} from '../../../../src/shared/agent-session/journal/agent-session-journal-types'
import type { PodMessage, PodReplyTurn, PodTranscript } from '../core/pod-chat-model'
import {
  emptyPodTranscriptState,
  isPodTranscriptSnapshot,
  podTranscriptView,
  reducePodTranscript,
  type PodTranscriptState
} from '../core/pod-transcript'
import {
  POD_SPEECH_AUTOPLAY_START,
  podSpeechAutoplayStep,
  type PodSpeechAutoplay
} from './pod-speech-autoplay'
import { podTimeline } from '../core/pod-timeline'
import { podSpeechTurns } from './pod-speech-turns'

const reply = (id: string, text = `${id} の返信です。`, streaming = false): PodMessage => ({
  kind: 'text',
  id,
  role: 'assistant',
  text,
  at: null,
  streaming
})
const mine = (id: string): PodMessage => ({
  kind: 'text',
  id,
  role: 'user',
  text: '質問です',
  at: null,
  streaming: false
})
const transcript = (
  chatId: string,
  messages: PodMessage[],
  replying = false,
  turns?: Record<string, PodReplyTurn>
): PodTranscript => ({
  chatId,
  fence: 1,
  messages,
  replying,
  ended: false,
  ...(turns ? { replyTurns: new Map(Object.entries(turns)) } : {})
})

/** Feeds updates the way the chat screen does: `snapshot` is a new object for each host snapshot. */
function feeder(chatId = 'c1') {
  let state: PodSpeechAutoplay = POD_SPEECH_AUTOPLAY_START
  let snapshot: object = {}
  const step = (
    messages: PodMessage[],
    options: {
      snapshot?: boolean
      enabled?: boolean
      chat?: string
      replying?: boolean
      turns?: Record<string, PodReplyTurn>
    } = {}
  ) => {
    if (options.snapshot) {
      snapshot = {}
    }
    const chat = options.chat ?? chatId
    const result = podSpeechAutoplayStep(state, {
      chatId: chat,
      transcript: transcript(chat, messages, options.replying, options.turns),
      snapshot,
      enabled: options.enabled ?? true
    })
    state = result.state
    return result.replies.map((each) => each.id)
  }
  return step
}

describe('podSpeechAutoplayStep', () => {
  it('reads only a reply that finishes after the chat opened, once', () => {
    const step = feeder()
    const history = [mine('u1'), reply('a1'), mine('u2'), reply('a2')]
    expect(step(history, { snapshot: true })).toEqual([])
    expect(step([...history, mine('u3')])).toEqual([])
    expect(step([...history, mine('u3'), reply('a3', '書いて', true)])).toEqual([])
    expect(step([...history, mine('u3'), reply('a3', '書いています。', false)])).toEqual(['a3'])
    expect(step([...history, mine('u3'), reply('a3', '書いています。', false)])).toEqual([])
  })

  it('reads nothing a reload or reconnect snapshot brings back, except a reply it saw being written', () => {
    const step = feeder()
    expect(step([reply('a1')], { snapshot: true })).toEqual([])
    expect(step([reply('a1'), mine('u2'), reply('a2', '途中', true)])).toEqual([])
    const missed = [
      reply('a1'),
      mine('u2'),
      reply('a2', '途中まで書いて終わりました。'),
      reply('a3'),
      reply('a4')
    ]
    expect(step(missed, { snapshot: true })).toEqual(['a2'])
    expect(step([...missed, reply('a5')])).toEqual(['a5'])
  })

  it('never reads older rows that load above the newest one', () => {
    const step = feeder()
    expect(step([mine('u9'), reply('a9')], { snapshot: true })).toEqual([])
    expect(step([reply('a7'), mine('u8'), reply('a8'), mine('u9'), reply('a9')])).toEqual([])
    expect(
      step([reply('a7'), mine('u8'), reply('a8'), mine('u9'), reply('a9'), reply('a10')])
    ).toEqual(['a10'])
  })

  it('starts over for another chat, reading none of its history', () => {
    const step = feeder()
    expect(step([reply('a1')], { snapshot: true })).toEqual([])
    expect(step([reply('b1'), reply('b2')], { chat: 'c2' })).toEqual([])
    expect(step([reply('b1'), reply('b2'), reply('b3')], { chat: 'c2' })).toEqual(['b3'])
    expect(step([reply('a1'), reply('a2')], { snapshot: true })).toEqual([])
  })

  it('reads nothing while off, and on again only what finishes from then on', () => {
    const step = feeder()
    expect(step([reply('a1')], { snapshot: true, enabled: false })).toEqual([])
    expect(step([reply('a1'), reply('a2', '途中', true)])).toEqual([])
    expect(step([reply('a1'), reply('a2', '終わりました。')], { enabled: false })).toEqual([])
    expect(
      step([reply('a1'), reply('a2', '終わりました。'), reply('a3', '書いて', true)], {
        enabled: false
      })
    ).toEqual([])
    expect(
      step([reply('a1'), reply('a2', '終わりました。'), reply('a3', '書き終えました。')])
    ).toEqual(['a3'])
  })

  it('skips silent and empty replies and the person’s own words', () => {
    const step = feeder()
    expect(step([], { snapshot: true })).toEqual([])
    expect(step([mine('u1'), reply('q', 'NO_REPLY'), reply('e', '  '), reply('r', '---')])).toEqual(
      []
    )
  })

  it('takes a burst of finished replies as a replay and reads only the newest', () => {
    const step = feeder()
    expect(step([reply('a1')], { snapshot: true })).toEqual([])
    expect(step([reply('a1'), reply('a2'), reply('a3'), reply('a4')])).toEqual(['a4'])
    expect(
      step([reply('a1'), reply('a2'), reply('a3'), reply('a4'), reply('a5'), reply('a6')])
    ).toEqual(['a6'])
  })

  it('holds a running turn and reads only the reply it ends with', () => {
    const step = feeder()
    const asked = [mine('u1')]
    expect(step(asked, { snapshot: true, replying: true })).toEqual([])
    // projectPodMessages keeps only the turn's last row streaming, so the first finishes early.
    expect(step([...asked, reply('p1', '調べています', true)], { replying: true })).toEqual([])
    expect(
      step([...asked, reply('p1', '調べています。'), reply('p2', '結果は', true)], {
        replying: true
      })
    ).toEqual([])
    expect(
      step([...asked, reply('p1', '調べています。'), reply('p2', '結果は晴れです。')])
    ).toEqual(['p2'])
    expect(
      step([...asked, reply('p1', '調べています。'), reply('p2', '結果は晴れです。')])
    ).toEqual([])
  })

  it('reads nothing of a turn that ends in NO_REPLY, which the chat never shows', () => {
    const step = feeder()
    expect(step([mine('u1')], { snapshot: true, replying: true })).toEqual([])
    expect(step([mine('u1'), reply('p1', '調べています', true)], { replying: true })).toEqual([])
    // The quiet answer streams hidden: the progress row finishes while the turn still runs.
    expect(step([mine('u1'), reply('p1', '調べています。')], { replying: true })).toEqual([])
    expect(step([mine('u1'), reply('p1', '調べています。')])).toEqual([])
  })

  it('reads a turn that arrives whole by its last reply alone', () => {
    const step = feeder()
    expect(step([mine('u1')], { snapshot: true })).toEqual([])
    expect(step([mine('u1'), reply('p1', '調べています。'), reply('p2', '晴れです。')])).toEqual([
      'p2'
    ])
  })

  it('treats a row loading above the last row shown as history, even after an empty start', () => {
    const step = feeder()
    expect(step([], { snapshot: true })).toEqual([])
    expect(step([reply('a')])).toEqual(['a'])
    expect(step([reply('a'), reply('c')])).toEqual(['c'])
    expect(step([reply('a'), reply('b'), reply('c')])).toEqual([])
  })

  it('reads only the appended row when an older one loads in the same update', () => {
    const step = feeder()
    expect(step([reply('a')], { snapshot: true })).toEqual([])
    expect(step([reply('a'), reply('c')])).toEqual(['c'])
    expect(step([reply('a'), reply('b'), reply('c'), reply('d')])).toEqual(['d'])
    expect(step([reply('a'), reply('b'), reply('b2'), reply('c'), reply('d')])).toEqual([])
  })

  it('still reads a reply seen being written when it finishes above a newer row', () => {
    const step = feeder()
    expect(step([reply('a')], { snapshot: true })).toEqual([])
    expect(step([reply('a'), reply('w', '書いて', true), mine('u2')])).toEqual([])
    expect(step([reply('a'), reply('w', '書き終えました。'), mine('u2')])).toEqual(['w'])
  })

  it('reads a row seen in a running turn only as the answer its turn’s record names', () => {
    const turn = (end: PodReplyTurn['end'], answerId: string | null = null): PodReplyTurn => ({
      id: 't1',
      end,
      answerId
    })
    const rows = [mine('u1'), reply('p1', '調べています。'), reply('p2', '晴れです。')]
    const running = { p1: turn('running'), p2: turn('running') }
    const answered = { p1: turn('answered', 'p2'), p2: turn('answered', 'p2') }
    const guessed: PodReplyTurn = { ...turn('answered', 'p2'), guessed: true }
    const ENDS: [string, { snapshot?: boolean; turns?: Record<string, PodReplyTurn> }, string[]][] =
      [
        ['its record says it answered', { turns: answered }, ['p2']],
        ['a re-read whose record says it answered', { snapshot: true, turns: answered }, ['p2']],
        // The chat lost track of the turn: its rows name none, or its rows alone judge it.
        ['its rows turn unknown', {}, []],
        ['a re-read where its rows turn unknown', { snapshot: true }, []],
        ['a re-read where its rows alone judge it', { snapshot: true, turns: { p2: guessed } }, []]
      ]
    for (const [, ending, read] of ENDS) {
      const step = feeder()
      expect(step([mine('u1')], { snapshot: true })).toEqual([])
      expect(step(rows, { turns: running })).toEqual([])
      expect(step(rows, ending)).toEqual(read)
    }
  })
})

describe("podSpeechAutoplayStep on the host's own transcript", () => {
  const entry = (
    itemId: string,
    sequence: number,
    body: AgentJournalItemBody,
    revision = 1
  ): AgentJournalRenderItem => ({
    itemId,
    revision,
    sequence,
    observedAt: 1000 + sequence,
    body,
    turnScope: body.kind === 'turn' ? undefined : { kind: 'turn', turnItemId: 't' }
  })
  const say = (role: 'user' | 'assistant', text: string): AgentJournalItemBody => ({
    kind: 'message',
    role,
    blocks: [{ type: 'text', text }]
  })
  const turn = (state: 'running' | 'completed'): AgentJournalItemBody => ({
    kind: 'turn',
    turnId: 't',
    state
  })
  // Only what podTranscriptView reads; the page's other fields don't matter here.
  const snapshotEvent = (items: AgentJournalRenderItem[]): AgentSessionSubscribeEvent =>
    JSON.parse(
      JSON.stringify({
        type: 'snapshot',
        sessionId: 's',
        fence: 1,
        page: { items, removedItemIds: [] }
      })
    )
  const batchEvent = (items: AgentJournalRenderItem[]): AgentSessionSubscribeEvent =>
    JSON.parse(
      JSON.stringify({
        type: 'batch',
        sessionId: 's',
        batch: { items, removedItemIds: [], submissions: [] }
      })
    )

  function chat(answer: string) {
    let host: PodTranscriptState = emptyPodTranscriptState('c1')
    let state: PodSpeechAutoplay = POD_SPEECH_AUTOPLAY_START
    // One host snapshot opens the chat; every later update is a live batch.
    const snapshot = { read: 'snapshot' }
    const apply = (event: AgentSessionSubscribeEvent) => {
      host = reducePodTranscript(host, event)
      const result = podSpeechAutoplayStep(state, {
        chatId: 'c1',
        transcript: { ...podTranscriptView(host), chatId: 'c1' },
        snapshot,
        enabled: true
      })
      state = result.state
      return result.replies.map((each) => each.text)
    }
    return [
      apply(
        snapshotEvent([entry('u', 1, say('user', '天気は？')), entry('t', 2, turn('running'))])
      ),
      apply(batchEvent([entry('r1', 3, say('assistant', '調べています。'))])),
      apply(batchEvent([entry('r2', 4, say('assistant', '結果は'))])),
      apply(batchEvent([entry('r2', 4, say('assistant', answer), 2)])),
      apply(batchEvent([entry('t', 2, turn('completed'), 2)]))
    ]
  }

  it('reads the answer once the turn completes, never the progress before it', () => {
    expect(chat('結果は晴れです。')).toEqual([[], [], [], [], ['結果は晴れです。']])
  })

  it('reads nothing when the turn ends in NO_REPLY', () => {
    expect(chat('NO_REPLY')).toEqual([[], [], [], [], []])
  })
})

describe('podSpeechTurns', () => {
  const keys = (messages: PodMessage[], replying: boolean) => [
    ...podSpeechTurns(podTimeline(messages, 0), { replying }).keys()
  ]
  const past = [mine('u1'), reply('a1', '前の答えです。')]

  it('gives no speaker to the turn still running, and keeps one on every finished turn', () => {
    // The running turn's progress has finished while its answer streams: the turn has no speaker.
    const running = [
      ...past,
      mine('u2'),
      reply('p1', '調べています。'),
      reply('p2', '結果は', true)
    ]
    expect(keys(running, true)).toEqual(['a1'])
    // Its answer hidden (NO_REPLY streaming), the progress alone ends the chat while it runs.
    expect(keys([...past, mine('u2'), reply('p1', '調べています。')], true)).toEqual(['a1'])
    expect(keys([...past, mine('u2'), reply('p1', '調べています。')], false)).toEqual(['a1', 'p1'])
    expect(keys([...past, mine('u2')], true)).toEqual(['a1'])
  })
})

describe("hands-free and the reply speaker judge the host's turns alike", () => {
  type Scope = AgentJournalRenderItem['turnScope']
  const DAY_END = new Date(2026, 11, 21, 23, 59).getTime()
  const NEXT_DAY = new Date(2026, 11, 22, 0, 0).getTime()
  const entry = (
    itemId: string,
    sequence: number,
    body: AgentJournalItemBody,
    options: { revision?: number; at?: number; scope?: Scope } = {}
  ): AgentJournalRenderItem => ({
    itemId,
    revision: options.revision ?? 1,
    sequence,
    observedAt: options.at ?? DAY_END - 60_000 + sequence,
    body,
    turnScope: options.scope
  })
  const say = (role: 'user' | 'assistant', text: string): AgentJournalItemBody => ({
    kind: 'message',
    role,
    blocks: [{ type: 'text', text }]
  })
  const turn = (id: string, state: 'running' | 'completed'): AgentJournalItemBody => ({
    kind: 'turn',
    turnId: id,
    state
  })
  const inTurn = (turnItemId: string): Scope => ({ kind: 'turn', turnItemId })
  const UNKNOWN: Scope = { kind: 'unknown' }
  // Only what podTranscriptView reads; the page's other fields don't matter here. `latestTurn` is
  // the host's newest turn, left out as an older host does when not given.
  const snapshotEvent = (
    items: AgentJournalRenderItem[],
    latestTurn?: AgentSessionLatestTurn | null
  ): AgentSessionSubscribeEvent =>
    JSON.parse(
      JSON.stringify({
        type: 'snapshot',
        sessionId: 's',
        fence: 1,
        page: { items, removedItemIds: [], latestTurn }
      })
    )
  const batchEvent = (
    items: AgentJournalRenderItem[],
    latestTurn?: AgentSessionLatestTurn | null
  ): AgentSessionSubscribeEvent =>
    JSON.parse(
      JSON.stringify({
        type: 'batch',
        sessionId: 's',
        batch: { items, removedItemIds: [], submissions: [] },
        latestTurn
      })
    )

  /** The chat as the screen sees it: what hands-free reads and the speakers each update shows. A
   *  host snapshot is a new whole-chat read, as on screen. */
  function chat() {
    let host: PodTranscriptState = emptyPodTranscriptState('c1')
    let state: PodSpeechAutoplay = POD_SPEECH_AUTOPLAY_START
    let snapshot = {}
    return (event: AgentSessionSubscribeEvent) => {
      host = reducePodTranscript(host, event)
      snapshot = isPodTranscriptSnapshot(event) ? {} : snapshot
      const view = podTranscriptView(host)
      const result = podSpeechAutoplayStep(state, {
        chatId: 'c1',
        transcript: view,
        snapshot,
        enabled: true
      })
      state = result.state
      const speakers = [...podSpeechTurns(podTimeline(view.messages, NEXT_DAY), view).values()]
      return {
        read: result.replies.map((each) => each.text),
        speakers: speakers.map((each) => each.rows.map((row) => row.text))
      }
    }
  }
  const PAST = [
    entry('u0', 1, say('user', '昨日の件は？')),
    entry('t0', 2, turn('t0', 'completed')),
    entry('a0', 3, say('assistant', '片付きました。'), { scope: inTurn('t0') })
  ]
  const ASKED = [
    ...PAST,
    entry('u1', 4, say('user', '天気は？')),
    entry('t1', 5, turn('t1', 'running'))
  ]
  const DONE_BEFORE = [['片付きました。']]

  for (const scope of [inTurn('t1'), UNKNOWN]) {
    describe(`with rows scoped ${scope === UNKNOWN ? 'unknown' : 'to their turn'}`, () => {
      const progress = entry('p1', 6, say('assistant', '調べています。'), { scope })
      const quiet = entry('p2', 7, say('assistant', 'NO_REPLY'), { scope })
      const answer = entry('p2', 7, say('assistant', '結果は晴れです。'), { scope })
      const completed = entry('t1', 5, turn('t1', 'completed'), { revision: 2 })

      it('reads nothing when NO_REPLY and the turn’s end come with the progress finishing', () => {
        const apply = chat()
        expect(apply(snapshotEvent(ASKED))).toEqual({ read: [], speakers: DONE_BEFORE })
        expect(apply(batchEvent([progress]))).toEqual({ read: [], speakers: DONE_BEFORE })
        expect(apply(batchEvent([quiet, completed]))).toEqual({ read: [], speakers: DONE_BEFORE })
      })

      it('reads nothing when NO_REPLY and the turn’s end come in updates of their own', () => {
        const apply = chat()
        expect(apply(snapshotEvent(ASKED))).toEqual({ read: [], speakers: DONE_BEFORE })
        expect(apply(batchEvent([progress]))).toEqual({ read: [], speakers: DONE_BEFORE })
        expect(apply(batchEvent([quiet]))).toEqual({ read: [], speakers: DONE_BEFORE })
        expect(apply(batchEvent([completed]))).toEqual({ read: [], speakers: DONE_BEFORE })
      })

      it('reads the answer alone when it comes with the turn’s end, and speaks the turn after', () => {
        const apply = chat()
        expect(apply(snapshotEvent(ASKED))).toEqual({ read: [], speakers: DONE_BEFORE })
        expect(apply(batchEvent([progress]))).toEqual({ read: [], speakers: DONE_BEFORE })
        expect(apply(batchEvent([answer, completed]))).toEqual({
          read: ['結果は晴れです。'],
          speakers: [...DONE_BEFORE, ['調べています。', '結果は晴れです。']]
        })
      })
    })
  }

  // How a turn may end short of an answer (agent-journal-turn-lifecycle.ts): what it said is
  // progress, never read by hands-free nor offered on a speaker.
  type Lifecycle = Omit<Extract<AgentJournalItemBody, { kind: 'turn' }>, 'kind' | 'turnId'>
  const STOPPED: Record<string, Lifecycle> = {
    interrupted: { state: 'interrupted' },
    unverifiable: { state: 'unverifiable' },
    'completed as cancelled': { state: 'completed', outcome: 'cancellation' },
    'completed as cancelled for a newer message': {
      state: 'completed',
      outcome: 'cancellation',
      steered: true
    },
    'completed as failed': { state: 'completed', outcome: 'failure' },
    'completed as superseded': { state: 'completed', outcome: 'superseded' }
  }
  const ended = (id: string, lifecycle: Lifecycle): AgentJournalItemBody => ({
    kind: 'turn',
    turnId: id,
    ...lifecycle
  })
  for (const [how, lifecycle] of Object.entries(STOPPED)) {
    for (const scope of [inTurn('t1'), UNKNOWN]) {
      describe(`a turn ${how}, rows scoped ${scope === UNKNOWN ? 'unknown' : 'to it'}`, () => {
        const progress = entry('p1', 6, say('assistant', '調べています。'), { scope })
        const end = entry('t1', 5, ended('t1', lifecycle), { revision: 2 })

        it('reads nothing of its progress and gives it no speaker, when it ends on its own', () => {
          const apply = chat()
          expect(apply(snapshotEvent(ASKED))).toEqual({ read: [], speakers: DONE_BEFORE })
          expect(apply(batchEvent([progress]))).toEqual({ read: [], speakers: DONE_BEFORE })
          expect(apply(batchEvent([end]))).toEqual({ read: [], speakers: DONE_BEFORE })
        })

        it('reads nothing of its progress when that progress and the end come together', () => {
          const apply = chat()
          expect(apply(snapshotEvent(ASKED))).toEqual({ read: [], speakers: DONE_BEFORE })
          expect(apply(batchEvent([progress, end]))).toEqual({ read: [], speakers: DONE_BEFORE })
        })

        it('reads only the answer of the next turn, which completes', () => {
          const apply = chat()
          expect(apply(snapshotEvent(ASKED))).toEqual({ read: [], speakers: DONE_BEFORE })
          expect(apply(batchEvent([progress]))).toEqual({ read: [], speakers: DONE_BEFORE })
          expect(apply(batchEvent([end]))).toEqual({ read: [], speakers: DONE_BEFORE })
          const next = scope === UNKNOWN ? UNKNOWN : inTurn('t2')
          expect(
            apply(
              batchEvent([
                entry('u2', 8, say('user', 'もう一度')),
                entry('t2', 9, turn('t2', 'running'))
              ])
            )
          ).toEqual({ read: [], speakers: DONE_BEFORE })
          const answer = entry('a2', 10, say('assistant', '晴れです。'), { scope: next })
          expect(
            apply(
              batchEvent([
                answer,
                entry('t2', 9, ended('t2', { state: 'completed' }), { revision: 2 })
              ])
            )
          ).toEqual({ read: ['晴れです。'], speakers: [...DONE_BEFORE, ['晴れです。']] })
        })
      })
    }
  }

  it('reads the answer of a turn the provider says succeeded', () => {
    const apply = chat()
    expect(apply(snapshotEvent(ASKED))).toEqual({ read: [], speakers: DONE_BEFORE })
    const progress = entry('p1', 6, say('assistant', '調べています。'), { scope: inTurn('t1') })
    expect(apply(batchEvent([progress]))).toEqual({ read: [], speakers: DONE_BEFORE })
    const answer = entry('p2', 7, say('assistant', '晴れです。'), { scope: inTurn('t1') })
    const success = ended('t1', { state: 'completed', outcome: 'success' })
    expect(apply(batchEvent([answer, entry('t1', 5, success, { revision: 2 })]))).toEqual({
      read: ['晴れです。'],
      speakers: [...DONE_BEFORE, ['調べています。', '晴れです。']]
    })
  })

  // The journal may scope a turn's progress to it and leave its answer `unknown`, or the other way
  // round: the progress row streams while the answer is drawn finished, an update before the end.
  for (const [progressScope, answerScope] of [
    [inTurn('t1'), UNKNOWN],
    [UNKNOWN, inTurn('t1')]
  ]) {
    const named = (scope: Scope) => (scope === UNKNOWN ? 'unknown' : 'scoped')
    describe(`progress ${named(progressScope)}, answer ${named(answerScope)}`, () => {
      const progress = entry('p1', 6, say('assistant', '調べています。'), { scope: progressScope })
      const answer = entry('p2', 7, say('assistant', '晴れです。'), { scope: answerScope })
      const completed = entry('t1', 5, turn('t1', 'completed'), { revision: 2 })
      const spoken = [...DONE_BEFORE, ['調べています。', '晴れです。']]

      it('reads the answer once when only the end comes after it', () => {
        const apply = chat()
        expect(apply(snapshotEvent(ASKED))).toEqual({ read: [], speakers: DONE_BEFORE })
        expect(apply(batchEvent([progress]))).toEqual({ read: [], speakers: DONE_BEFORE })
        expect(apply(batchEvent([answer]))).toEqual({ read: [], speakers: DONE_BEFORE })
        expect(apply(batchEvent([completed]))).toEqual({ read: ['晴れです。'], speakers: spoken })
        // A later revision of the finished turn, or of its answer, reads nothing again.
        const revised = entry('t1', 5, turn('t1', 'completed'), { revision: 3 })
        expect(apply(batchEvent([revised]))).toEqual({ read: [], speakers: spoken })
        const same = entry('p2', 7, say('assistant', '晴れです。'), {
          scope: answerScope,
          revision: 2
        })
        expect(apply(batchEvent([same]))).toEqual({ read: [], speakers: spoken })
      })

      it('reads the answer once when it comes with the end', () => {
        const apply = chat()
        expect(apply(snapshotEvent(ASKED))).toEqual({ read: [], speakers: DONE_BEFORE })
        expect(apply(batchEvent([progress]))).toEqual({ read: [], speakers: DONE_BEFORE })
        expect(apply(batchEvent([answer, completed]))).toEqual({
          read: ['晴れです。'],
          speakers: spoken
        })
        expect(apply(batchEvent([]))).toEqual({ read: [], speakers: spoken })
      })

      it('reads nothing of a chat opened on the finished turn', () => {
        const apply = chat()
        expect(apply(snapshotEvent([...ASKED, progress, answer, completed]))).toEqual({
          read: [],
          speakers: spoken
        })
      })
    })
  }

  // A long chat read again (a reconnect, a reopen): the host's page is the journal's last 75 items,
  // as buildAgentSessionHistoryPage reads it, and names the newest turn of the whole journal
  // (`latestTurn`), whose record 74 tool rows after its progress pushed off that page.
  const tools = (from: number, count: number) =>
    Array.from({ length: count }, (_, index) =>
      entry(`s${from + index}`, from + index, { kind: 'status', text: 'ツールを実行しました。' })
    )
  const newest = (journal: AgentJournalRenderItem[]) => latestStructuredAgentSessionTurn(journal)
  const reread = (journal: AgentJournalRenderItem[]) =>
    snapshotEvent(journal.slice(-AGENT_SESSION_INITIAL_HISTORY_LIMIT), newest(journal))
  const LONG: Record<string, Lifecycle> = { ...STOPPED, 'still running': { state: 'running' } }
  for (const [how, lifecycle] of Object.entries(LONG)) {
    for (const scope of [inTurn('t1'), UNKNOWN]) {
      const named = scope === UNKNOWN ? 'unknown' : 'to it'
      describe(`a long chat whose turn is ${how} off its page, rows scoped ${named}`, () => {
        const progress = entry('p1', 6, say('assistant', '調べています。'), { scope })
        const end = entry('t1', 5, ended('t1', lifecycle), { revision: 2 })
        const live = [...ASKED, progress, ...tools(7, 74)]
        const journal = [...ASKED.slice(0, -1), end, progress, ...tools(7, 74)]

        it('reads nothing of the progress left on the page, and gives it no speaker', () => {
          const apply = chat()
          expect(apply(snapshotEvent(ASKED, newest(ASKED)))).toEqual({
            read: [],
            speakers: DONE_BEFORE
          })
          expect(apply(batchEvent([progress], newest(live)))).toEqual({
            read: [],
            speakers: DONE_BEFORE
          })
          expect(apply(batchEvent(tools(7, 74), newest(live)))).toEqual({
            read: [],
            speakers: DONE_BEFORE
          })
          // The progress opens the page; the turn's record is left out.
          const onPage = journal.slice(-AGENT_SESSION_INITIAL_HISTORY_LIMIT)
          expect([onPage[0]?.itemId, onPage.some((item) => item.itemId === 't1')]).toEqual([
            'p1',
            false
          ])
          expect(apply(reread(journal))).toEqual({ read: [], speakers: [] })
        })

        it('reads nothing when the host tells the end in an update after a re-read', () => {
          const apply = chat()
          expect(apply(reread(live))).toEqual({ read: [], speakers: [] })
          const more = entry('p2', 81, say('assistant', 'まだ調べています。'), { scope })
          expect(apply(batchEvent([more], newest(live)))).toEqual({ read: [], speakers: [] })
          const after = [...journal, more, ...tools(82, 1)]
          expect(apply(batchEvent(tools(82, 1), newest(after)))).toEqual({
            read: [],
            speakers: []
          })
        })
      })
    }
  }

  for (const scope of [inTurn('t1'), UNKNOWN]) {
    describe(`a long chat whose turn succeeded off its page, rows scoped ${scope === UNKNOWN ? 'unknown' : 'to it'}`, () => {
      const progress = entry('p1', 6, say('assistant', '調べています。'), { scope })
      const answer = entry('p2', 7, say('assistant', '晴れです。'), { scope })
      const success = entry('t1', 5, ended('t1', { state: 'completed', outcome: 'success' }), {
        revision: 2
      })
      const live = [...ASKED, progress, answer, ...tools(8, 73)]
      const journal = [...ASKED.slice(0, -1), success, progress, answer, ...tools(8, 73)]

      it('reads only the answer when the chat re-reads it', () => {
        const apply = chat()
        expect(apply(snapshotEvent(ASKED, newest(ASKED)))).toEqual({
          read: [],
          speakers: DONE_BEFORE
        })
        expect(apply(batchEvent([progress, answer], newest(live)))).toEqual({
          read: [],
          speakers: DONE_BEFORE
        })
        expect(apply(batchEvent(tools(8, 73), newest(live)))).toEqual({
          read: [],
          speakers: DONE_BEFORE
        })
        expect(apply(reread(journal))).toEqual({
          read: ['晴れです。'],
          speakers: [['調べています。', '晴れです。']]
        })
      })

      it('reads only the answer when the host tells the end in an update after a re-read', () => {
        const apply = chat()
        const asked = [...ASKED, progress, ...tools(8, 74)]
        expect(apply(reread(asked))).toEqual({ read: [], speakers: [] })
        const late = entry('p3', 82, say('assistant', '晴れです。'), { scope })
        expect(apply(batchEvent([late], newest(asked)))).toEqual({ read: [], speakers: [] })
        const done = [...ASKED.slice(0, -1), success, progress, ...tools(8, 74), late]
        expect(apply(batchEvent(tools(83, 1), newest(done)))).toEqual({
          read: ['晴れです。'],
          speakers: [['調べています。', '晴れです。']]
        })
      })
    })
  }

  it('gives a turn split by midnight no speaker until it ends, then reads its answer', () => {
    const apply = chat()
    const scope = inTurn('t1')
    expect(apply(snapshotEvent(ASKED))).toEqual({ read: [], speakers: DONE_BEFORE })
    const progress = entry('p1', 6, say('assistant', '調べています。'), { at: DAY_END, scope })
    expect(apply(batchEvent([progress]))).toEqual({ read: [], speakers: DONE_BEFORE })
    // The next row starts a new day: a time line splits the running turn under two headings.
    const writing = entry('p2', 7, say('assistant', '結果は'), { at: NEXT_DAY, scope })
    expect(apply(batchEvent([writing]))).toEqual({ read: [], speakers: DONE_BEFORE })
    const answer = entry('p2', 7, say('assistant', '結果は晴れです。'), {
      at: NEXT_DAY,
      scope,
      revision: 2
    })
    expect(apply(batchEvent([answer]))).toEqual({ read: [], speakers: DONE_BEFORE })
    expect(apply(batchEvent([entry('t1', 5, turn('t1', 'completed'), { revision: 2 })]))).toEqual({
      read: ['結果は晴れです。'],
      speakers: [...DONE_BEFORE, ['調べています。'], ['結果は晴れです。']]
    })
  })
})
