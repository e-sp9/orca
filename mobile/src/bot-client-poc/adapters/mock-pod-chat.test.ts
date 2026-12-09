import { describe, expect, it } from 'vitest'
import { podTapPick } from '../core/pod-ask-answer'
import type { PodAskMessage, PodTranscript } from '../core/pod-chat-model'
import { createMockPodChat } from './mock-pod-chat'

describe('createMockPodChat', () => {
  it('streams a reply after a send, ending with a settled message', async () => {
    const pod = createMockPodChat({ streamDelayMs: 0, now: () => 1_000_000 })
    const views: PodTranscript[] = []
    pod.openTranscript(
      'notes:home',
      (view) => views.push(view),
      () => {}
    )
    await pod.send('notes:home', { text: 'まとめて', imagePaths: [] })
    expect(views.some((view) => view.messages.at(-1)?.kind === 'text' && view.replying)).toBe(true)
    const last = views.at(-1)
    expect(last?.replying).toBe(false)
    expect(last?.messages.at(-1)).toMatchObject({ role: 'assistant', streaming: false })
  })

  it('answers an A/B/C card and clears the bot from 要確認', async () => {
    const pod = createMockPodChat({ streamDelayMs: 0 })
    const before = (await pod.listBots()).find((bot) => bot.id === 'release')?.needsYou ?? 0
    expect(before).toBeGreaterThan(0)
    let ask: PodAskMessage | undefined
    pod.openTranscript(
      'release:home',
      (view) => {
        ask = view.messages.find((message): message is PodAskMessage => message.kind === 'ask')
      },
      () => {}
    )
    expect(ask?.state).toBe('pending')
    await pod.answer('release:home', ask!, podTapPick(ask!, 'a'))
    expect(ask?.state).toBe('answered')
    expect((await pod.listBots()).find((bot) => bot.id === 'release')?.needsYou).toBe(before - 1)
  })

  it('shows an uploaded screenshot in the chat it was sent to', async () => {
    const pod = createMockPodChat({ streamDelayMs: 0 })
    const views: PodTranscript[] = []
    pod.openTranscript(
      'research:home',
      (view) => views.push(view),
      () => {}
    )
    const path = await pod.uploadImage('research:home', {
      name: 'shot.png',
      base64: 'iVBORw0KGgo='
    })
    await pod.send('research:home', { text: '', imagePaths: [path] })
    const image = views
      .flatMap((view) => view.messages)
      .find((message) => message.kind === 'image' && message.role === 'user')
    expect(image).toMatchObject({
      role: 'user',
      path,
      previewUri: 'data:image/png;base64,iVBORw0KGgo='
    })
  })

  it('opens a new chat that the thread list then includes', async () => {
    const pod = createMockPodChat({ streamDelayMs: 0 })
    const chatId = await pod.startThread('budget')
    expect((await pod.listThreads('budget')).map((thread) => thread.chatId)).toContain(chatId)
  })

  it('lists a Bot item waiting in Home, answers it, and drops it from 要確認', async () => {
    const pod = createMockPodChat({ streamDelayMs: 0 })
    const before = (await pod.listBots()).find((bot) => bot.id === 'release')?.needsYou ?? 0
    const [item] = await pod.listItemAsks('release', 'release:home')
    expect(item).toMatchObject({ kind: 'item-ask', itemNumber: 12, state: 'pending' })
    expect(await pod.listItemAsks('release', 'release:t2')).toEqual([])
    await expect(pod.answer('release:home', item!, podTapPick(item!, '0'))).resolves.toEqual({
      status: 'accepted'
    })
    expect(await pod.listItemAsks('release', 'release:home')).toEqual([])
    expect((await pod.listBots()).find((bot) => bot.id === 'release')?.needsYou).toBe(before - 1)
  })

  it('reads the demo host images and nothing else', async () => {
    const pod = createMockPodChat({ streamDelayMs: 0 })
    expect(await pod.readImage('/demo/research/hosting-chart.png', 'ws-research')).toMatch(
      /^data:image\/png;base64,iVBORw0KGgo/
    )
    expect(await pod.readImage('/demo/research/missing-export.png', 'ws-research')).toBeNull()
  })

  it('ends an image read the screen left with null', async () => {
    const pending: Array<() => void> = []
    const pod = createMockPodChat({ schedule: (run) => pending.push(run) })
    const leaving = new AbortController()
    const read = pod.readImage('/demo/research/hosting-chart.png', 'ws-research', leaving.signal)
    leaving.abort()
    await expect(read).resolves.toBeNull()
    pending.forEach((run) => run())
  })

  it("times the demo item's card at its ask", async () => {
    const pod = createMockPodChat({ streamDelayMs: 0, now: () => 10_000_000 })
    const [card] = await pod.listItemAsks('release', 'release:home')
    expect(card?.at).toBe(10_000_000 - 3 * 60_000)
  })
})
