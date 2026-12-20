import { describe, expect, it } from 'vitest'
import type { PodMessage, PodTranscript } from '../core/pod-chat-model'
import {
  POD_SPEECH_AUTOPLAY_START,
  podSpeechAutoplayStep,
  type PodSpeechAutoplay
} from './pod-speech-autoplay'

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
const transcript = (chatId: string, messages: PodMessage[]): PodTranscript => ({
  chatId,
  fence: 1,
  messages,
  replying: false,
  ended: false
})

/** Feeds updates the way the chat screen does: `snapshot` is a new object for each host snapshot. */
function feeder(chatId = 'c1') {
  let state: PodSpeechAutoplay = POD_SPEECH_AUTOPLAY_START
  let snapshot: object = {}
  const step = (
    messages: PodMessage[],
    options: { snapshot?: boolean; enabled?: boolean; chat?: string } = {}
  ) => {
    if (options.snapshot) {
      snapshot = {}
    }
    const chat = options.chat ?? chatId
    const result = podSpeechAutoplayStep(state, {
      chatId: chat,
      transcript: transcript(chat, messages),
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
    ).toEqual(['a5', 'a6'])
  })
})
