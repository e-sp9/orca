import { describe, expect, it } from 'vitest'
import type { AgentSessionSubscribeEvent } from '../../../../src/shared/agent-session/agent-session-wire'
import type {
  AgentJournalItemBody,
  AgentJournalRenderItem
} from '../../../../src/shared/agent-session/journal/agent-session-journal-types'
import type { PodMessage, PodTranscript } from '../core/pod-chat-model'
import {
  emptyPodTranscriptState,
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
const transcript = (chatId: string, messages: PodMessage[], replying = false): PodTranscript => ({
  chatId,
  fence: 1,
  messages,
  replying,
  ended: false
})

/** Feeds updates the way the chat screen does: `snapshot` is a new object for each host snapshot. */
function feeder(chatId = 'c1') {
  let state: PodSpeechAutoplay = POD_SPEECH_AUTOPLAY_START
  let snapshot: object = {}
  const step = (
    messages: PodMessage[],
    options: { snapshot?: boolean; enabled?: boolean; chat?: string; replying?: boolean } = {}
  ) => {
    if (options.snapshot) {
      snapshot = {}
    }
    const chat = options.chat ?? chatId
    const result = podSpeechAutoplayStep(state, {
      chatId: chat,
      transcript: transcript(chat, messages, options.replying),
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
    ...podSpeechTurns(podTimeline(messages, 0), replying).keys()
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
