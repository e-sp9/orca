import { describe, expect, it } from 'vitest'
import {
  applyPodHiddenChatsOp,
  applyPodOpenSubchatsOp,
  createPodChatMarkStore,
  parsePodChatMarks,
  POD_CHAT_MARKS_EMPTY,
  POD_HIDDEN_CHATS_STORAGE_KEY,
  POD_OPEN_SUBCHATS_STORAGE_KEY,
  podBotThreadMarks,
  podHostChatMarksKey,
  serializePodChatMarks
} from './pod-chat-marks'

describe('pod chat marks', () => {
  it('keys each host apart, as the other per-host stores do', () => {
    expect(podHostChatMarksKey(POD_HIDDEN_CHATS_STORAGE_KEY, 'host/1 a')).toBe(
      'podchat.hiddenChats.v1.host%2F1%20a'
    )
    expect(podHostChatMarksKey(POD_OPEN_SUBCHATS_STORAGE_KEY, 'h')).toBe(
      'podchat.openSubchats.v1.h'
    )
  })

  it('adds and removes ids per bot, returning the same marks when nothing changed', () => {
    const one = applyPodHiddenChatsOp(POD_CHAT_MARKS_EMPTY, {
      kind: 'add',
      botId: 'b',
      ids: ['x', 'y', 'x', '']
    })
    expect([...one]).toEqual([['b', ['x', 'y']]])
    expect(applyPodHiddenChatsOp(one, { kind: 'add', botId: 'b', ids: ['y'] })).toBe(one)
    // Marked again, an id moves to the newest end (the cap drops the oldest first).
    const again = applyPodHiddenChatsOp(one, { kind: 'add', botId: 'b', ids: ['x'] })
    expect(again.get('b')).toEqual(['y', 'x'])
    expect(applyPodHiddenChatsOp(again, { kind: 'remove', botId: 'b', ids: ['z'] })).toBe(again)
    const none = applyPodHiddenChatsOp(again, { kind: 'remove', botId: 'b', ids: ['x', 'y'] })
    expect(none.size).toBe(0)
  })

  it('keeps the newest open tabs when a bot opens more than its cap', () => {
    let marks = POD_CHAT_MARKS_EMPTY
    for (let index = 0; index < 50; index += 1) {
      marks = applyPodOpenSubchatsOp(marks, { kind: 'add', botId: 'b', ids: [`c${index}`] })
    }
    const kept = marks.get('b') ?? []
    expect(kept).toHaveLength(40)
    expect(kept[0]).toBe('c10')
    expect(kept[kept.length - 1]).toBe('c49')
  })

  it('reads a bad or foreign value as nothing saved, and drops bad entries one by one', () => {
    expect(parsePodChatMarks(null)).toBeNull()
    expect(parsePodChatMarks('{')).toBeNull()
    expect(parsePodChatMarks('[]')).toBeNull()
    const parsed = parsePodChatMarks(
      JSON.stringify({ a: ['x', 1, 'x', ''], '': ['y'], b: 'z', c: [] })
    )
    expect(parsed && [...parsed]).toEqual([['a', ['x']]])
    const round = parsePodChatMarks(serializePodChatMarks(new Map([['a', ['x', 'y']]])))
    expect(round && [...round]).toEqual([['a', ['x', 'y']]])
  })

  it('saves under its key, and a failed save stays for the session only', async () => {
    const saved = new Map<string, string>()
    const store = createPodChatMarkStore(
      {
        getItem: async (key) => saved.get(key) ?? null,
        setItem: async (key, value) => {
          saved.set(key, value)
        }
      },
      'k'
    )
    await store.save(new Map([['bot', ['chat']]]))
    expect(saved.get('k')).toBe('{"bot":["chat"]}')
    const loaded = await store.load()
    expect(loaded && [...loaded]).toEqual([['bot', ['chat']]])
    const failing = createPodChatMarkStore(
      {
        getItem: async () => null,
        setItem: async () => {
          throw new Error('full')
        }
      },
      'k2'
    )
    await expect(failing.save(new Map())).resolves.toBeUndefined()
  })

  it("reads one bot's marks with the chats made here that the host hasn't listed", () => {
    const hidden = new Map([['b', ['h']]])
    const kept = new Map([['b', ['k']]])
    const marks = podBotThreadMarks(hidden, kept, 'b', ['new'])
    expect([...marks.hidden]).toEqual(['h'])
    expect([...marks.kept]).toEqual(['k', 'new'])
    expect(podBotThreadMarks(hidden, kept, null).kept.size).toBe(0)
  })
})
