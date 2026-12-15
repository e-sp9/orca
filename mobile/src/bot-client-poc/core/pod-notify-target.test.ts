import { expect, it } from 'vitest'
import { createMockPodChat } from '../adapters/mock-pod-chat'
import { podAlertDestination } from './pod-notify-target'

it('resolves taps against the correct host, including non-home threads, item cards and missing chats', async () => {
  const facade = createMockPodChat()
  const bots = await facade.listBots()
  const target = {
    v: 1,
    hostId: 'mock',
    kind: 'done',
    botId: 'release',
    chatId: 'release:notes',
    itemUid: null
  } as const
  const signal = new AbortController().signal
  expect(await podAlertDestination(facade, bots, target, signal)).toMatchObject({
    kind: 'bot',
    botId: 'release',
    thread: { title: '公開ノート' }
  })
  expect(await podAlertDestination(facade, bots, { ...target, hostId: 'wrong' }, signal)).toEqual({
    kind: 'list',
    notice: expect.stringContaining('接続先')
  })
  expect(await podAlertDestination(facade, bots, { ...target, botId: 'deleted' }, signal)).toEqual({
    kind: 'list',
    notice: expect.stringContaining('Bot')
  })
  expect(await podAlertDestination(facade, bots, { ...target, botId: null }, signal)).toEqual({
    kind: 'list'
  })
  expect(
    await podAlertDestination(facade, bots, { ...target, chatId: 'gone' }, signal)
  ).toMatchObject({ thread: null, notice: expect.stringContaining('Home') })
  expect(
    await podAlertDestination(
      facade,
      bots,
      { ...target, kind: 'item', chatId: null, itemUid: 'demo-item-12' },
      signal
    )
  ).toMatchObject({ thread: { chatId: 'release:home' } })
})

it('takes a deleted item notification to its question over Home', async () => {
  const facade = createMockPodChat({ needs: 'elsewhere' })
  expect(
    await podAlertDestination(
      facade,
      await facade.listBots(),
      {
        v: 1,
        hostId: 'mock',
        kind: 'item',
        botId: 'release',
        chatId: null,
        itemUid: 'demo-item-21'
      },
      new AbortController().signal
    )
  ).toEqual({ kind: 'bot', botId: 'release', thread: null, itemUid: 'demo-item-21' })
})
