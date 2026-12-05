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
    expect((await pod.listBots()).find((bot) => bot.id === 'release')?.needsYou).toBe(1)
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
    expect((await pod.listBots()).find((bot) => bot.id === 'release')?.needsYou).toBe(0)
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
    const image = views.flatMap((view) => view.messages).find((message) => message.kind === 'image')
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
})
