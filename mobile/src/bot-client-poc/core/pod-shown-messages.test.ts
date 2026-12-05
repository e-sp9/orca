import { describe, expect, it } from 'vitest'
import type { PodMessage, PodPromptMessage } from './pod-chat-model'
import { podPromptAnsweredLocally, podTapPick } from './pod-ask-answer'
import { podItemAskMessage } from './pod-item-ask'
import { podPinnedBots } from './pod-bot-list'
import { createPodPinnedStore, parsePodPinned, POD_PINNED_STORAGE_KEY } from './pod-pinned-store'
import { podShownMessages } from './pod-shown-messages'

const say: PodMessage = {
  kind: 'text',
  id: 't',
  role: 'assistant',
  text: 'hi',
  at: 1,
  streaming: false
}
const shape = {
  body: '',
  decisions: [{ question: 'Go?', replies: [{ label: 'Yes', recommended: true }] }]
}
const ask = (uid: string, chat: string) =>
  podItemAskMessage(
    { uid, number: 1, title: uid, lastActivityAt: 1, chat: { id: chat } },
    { askId: 'e1', shape, open: [0] }
  )

describe('podShownMessages', () => {
  it('puts the chat items after the transcript and shows a local answer at once', () => {
    const waiting = ask('a', 'c1')
    const answered = new Map<string, PodPromptMessage>([
      [waiting.id, podPromptAnsweredLocally(waiting, podTapPick(waiting, '0'))]
    ])
    const shown = podShownMessages([say], [waiting], answered, 'c1')
    expect(shown.map((message) => message.id)).toEqual(['t', waiting.id])
    expect(shown[1]).toMatchObject({
      kind: 'item-ask',
      state: 'answered',
      answered: { '0': ['0'] }
    })
  })

  it('keeps an answered item the host stopped listing, but only in its own chat', () => {
    const done = podPromptAnsweredLocally(ask('a', 'c1'), { optionIds: { '0': ['0'] } })
    const answered = new Map<string, PodPromptMessage>([[done.id, done]])
    expect(podShownMessages([say], [], answered, 'c1').map((message) => message.id)).toEqual([
      't',
      done.id
    ])
    expect(podShownMessages([say], [], answered, 'c2').map((message) => message.id)).toEqual(['t'])
  })
})

describe('pinned store', () => {
  it('reads only a list of ids, newest three, and null when nothing usable was saved', () => {
    expect(parsePodPinned(null)).toBeNull()
    expect(parsePodPinned('not json')).toBeNull()
    expect(parsePodPinned('{"a":1}')).toBeNull()
    expect(parsePodPinned('["a", 3, "", "b", "a", "c", "d"]')).toEqual(['b', 'c', 'd'])
  })

  it('saves and loads through the given storage', async () => {
    const saved = new Map<string, string>()
    const store = createPodPinnedStore({
      getItem: async (key) => saved.get(key) ?? null,
      setItem: async (key, value) => {
        saved.set(key, value)
      }
    })
    expect(await store.load()).toBeNull()
    await store.save(['x', 'y'])
    expect(saved.get(POD_PINNED_STORAGE_KEY)).toBe('["x","y"]')
    expect(await store.load()).toEqual(['x', 'y'])
  })

  it('survives a storage that throws', async () => {
    const store = createPodPinnedStore({
      getItem: async () => {
        throw new Error('locked')
      },
      setItem: async () => {
        throw new Error('locked')
      }
    })
    await expect(store.load()).resolves.toBeNull()
    await expect(store.save(['x'])).resolves.toBeUndefined()
  })

  it('pins saved ids in order ahead of the most recent bots', () => {
    const bot = (id: string, lastActiveAt: number) => ({
      id,
      name: id,
      homeChatId: null,
      needsYou: 0,
      working: false,
      paused: false,
      preview: null,
      lastActiveAt,
      avatarColor: null,
      workspaceId: null,
      createdAt: null
    })
    const bots = [bot('a', 1), bot('b', 9), bot('c', 5)]
    expect(podPinnedBots(bots, parsePodPinned('["a"]') ?? []).map((each) => each.id)).toEqual([
      'a',
      'b',
      'c'
    ])
  })
})
