// An in-memory host for previews and tests: same interface as the RPC adapter, with a streamed
// reply so the UI's streaming path is exercised without a desktop. Demo data is generic on purpose.
import { demoJa } from '../locales/pod-demo-ja'
import { mockPodAlertHost } from './mock-pod-alerts'
import { botChatPreviewText } from '../../../../src/shared/bots/bot-chat-preview-text'
import type { PodChatFacade, PodTranscriptListener } from '../core/pod-chat-facade'
import {
  POD_APPROVAL_DECISION,
  podAnswerRequest,
  podPromptAnsweredLocally
} from '../core/pod-ask-answer'
import type { PodTranscript } from '../core/pod-chat-model'
import type { MockBot, MockChat } from './mock-pod-chat-demo-data'
import { podImageFormat } from '../core/pod-image-fit'
import { podShownPreview } from '../core/pod-transcript-noise'
import { demoReadBotAvatar } from './mock-pod-chat-demo-avatars'
import { DEMO_HOST_IMAGES } from './mock-pod-chat-demo-images'
import { demoNewThread } from './mock-pod-chat-demo-threads'
import { demoUsageFacade, type PodDemoUsageScenario } from './mock-pod-chat-demo-usage'
import { mockListedBots } from './mock-pod-chat-lists'
import { mockPodChatTidy } from './mock-pod-chat-tidy'
import {
  DEMO_ITEM_CHATS,
  demoReadVisual,
  demoHostBots,
  demoItemAsks,
  demoNeedsYouByChat
} from './mock-pod-chat-demo-extras'

export type MockPodChatOptions = {
  now?: () => number
  demoAlerts?: boolean
  /** Delay between streamed reply chunks; 0 streams synchronously (tests). */
  streamDelayMs?: number
  conn?: string
  schedule?: (run: () => void, ms: number) => void
  /** The AI usage the demo host reports (`normal` without it). */
  usage?: PodDemoUsageScenario
}

function mockPreview(text: string | null): string | null {
  return podShownPreview(text ? botChatPreviewText(text) : null)
}

export function createMockPodChat(options: MockPodChatOptions = {}): PodChatFacade {
  const now = options.now ?? Date.now
  const delay = options.streamDelayMs ?? 90
  const schedule =
    options.schedule ??
    ((run: () => void, ms: number) => {
      if (ms <= 0) {
        return run()
      }
      setTimeout(run, ms)
    })
  const bots = demoHostBots(now(), options.demoAlerts)
  for (const { bot, chats } of bots) {
    bot.preview = mockPreview(bot.preview)
    for (const { thread } of chats) {
      thread.preview = mockPreview(thread.preview)
    }
  }
  const itemAsks = demoItemAsks(now())
  const listeners = new Map<string, Set<PodTranscriptListener>>()
  const uploads = new Map<string, string>()
  let nextId = 1

  const findChat = (chatId: string): { bot: MockBot; chat: MockChat } | null => {
    for (const bot of bots) {
      const chat = bot.chats.find((each) => each.thread.chatId === chatId)
      if (chat) {
        return { bot, chat }
      }
    }
    return null
  }

  const recount = (bot: MockBot): void => {
    const counts = demoNeedsYouByChat(bot, itemAsks[bot.bot.id] ?? [])
    bot.bot = {
      ...bot.bot,
      working: bot.chats.some((chat) => chat.replying),
      needsYou: [...counts.values()].reduce((sum, count) => sum + count, 0)
    }
  }
  bots.forEach(recount)

  const view = (chatId: string, chat: MockChat): PodTranscript => ({
    chatId,
    fence: 1,
    messages: [...chat.messages],
    replying: chat.replying,
    ended: false
  })

  const publish = (chatId: string): void => {
    const found = findChat(chatId)
    if (!found) {
      return
    }
    found.chat.thread = { ...found.chat.thread, lastActiveAt: now() }
    recount(found.bot)
    found.bot.bot = { ...found.bot.bot, lastActiveAt: now() }
    listeners.get(chatId)?.forEach((listener) => listener(view(chatId, found.chat), false))
  }

  /** Streams a reply a few characters at a time, as the host's batches would. */
  const streamReply = (chatId: string, reply: string): void => {
    const found = findChat(chatId)
    if (!found) {
      return
    }
    const id = `m${nextId++}`
    found.chat.replying = true
    found.chat.messages.push({
      kind: 'text',
      id,
      role: 'assistant',
      text: '',
      at: now(),
      streaming: true
    })
    publish(chatId)
    const step = (shown: number): void => {
      const index = found.chat.messages.findIndex((message) => message.id === id)
      if (index === -1) {
        return
      }
      const done = shown >= reply.length
      found.chat.messages[index] = {
        kind: 'text',
        id,
        role: 'assistant',
        text: reply.slice(0, shown),
        at: now(),
        streaming: !done
      }
      if (done) {
        found.chat.replying = false
        const preview = mockPreview(reply)
        found.bot.bot = { ...found.bot.bot, preview }
        found.chat.thread = { ...found.chat.thread, preview, live: 'idle' }
      }
      publish(chatId)
      if (!done) {
        schedule(() => step(Math.min(reply.length, shown + 6)), delay)
      }
    }
    schedule(() => step(6), delay)
  }

  const cached = options.conn === 'reconnecting-list'
  const link = mockPodAlertHost(now, options.demoAlerts, cached ? 'reconnecting' : options.conn)
  return {
    source: 'mock',
    ...link,
    async listBots() {
      const connected = link.getHost().state === 'connected'
      if (!connected && options.conn === 'timeout') {
        throw new Error('Timed out while connecting')
      }
      return connected || cached ? mockListedBots(bots) : []
    },
    async listThreads(botId) {
      const bot = bots.find((each) => each.bot.id === botId)
      return bot ? bot.chats.map((chat) => ({ ...chat.thread })) : []
    },
    async startThread(botId) {
      const bot = bots.find((each) => each.bot.id === botId)
      if (!bot) {
        throw new Error('Bot が見つかりません')
      }
      const chatId = `${botId}:new-${nextId++}`
      bot.chats.push(demoNewThread(chatId, now()))
      return chatId
    },
    ...mockPodChatTidy({
      findChat,
      onDeleted: (bot, chatId) => {
        listeners.delete(chatId)
        recount(bot)
      }
    }),
    openTranscript(chatId, listener, onError) {
      const found = findChat(chatId)
      if (!found) {
        onError('チャットが見つかりません')
        return () => {}
      }
      if (chatId === 'research:home' && itemAsks.research?.some((ask) => ask.state === 'pending')) {
        found.chat.replying = true
        found.chat.thread = { ...found.chat.thread, live: 'replying' }
        recount(found.bot)
      }
      const set = listeners.get(chatId) ?? new Set()
      set.add(listener)
      listeners.set(chatId, set)
      listener(view(chatId, found.chat), true)
      return () => {
        set.delete(listener)
      }
    },
    async uploadImage(chatId, image) {
      const path = `/mock/${chatId}/attachments/${nextId++}-${image.name}`
      const mimeType = podImageFormat(image.base64)?.mimeType ?? 'image/png'
      uploads.set(path, `data:${mimeType};base64,${image.base64}`)
      return path
    },
    async send(chatId, message) {
      const found = findChat(chatId)
      if (!found) {
        return { status: 'rejected', message: demoJa.missingChat }
      }
      for (const path of message.imagePaths) {
        found.chat.messages.push({
          kind: 'image',
          id: `m${nextId++}`,
          role: 'user',
          path,
          previewUri: uploads.get(path) ?? null,
          at: now()
        })
      }
      if (message.text.trim().length > 0) {
        found.chat.messages.push({
          kind: 'text',
          id: `m${nextId++}`,
          role: 'user',
          text: message.text.trim(),
          at: now(),
          streaming: false
        })
      }
      publish(chatId)
      streamReply(
        chatId,
        message.imagePaths.length > 0
          ? 'スクリーンショットを受け取りました。内容を確認して対応方針をまとめます。'
          : '了解しました。進め方を整理して、決まったらここで報告します。'
      )
      return { status: 'accepted' }
    },
    async listNeedsYouByChat(botId) {
      const bot = bots.find((each) => each.bot.id === botId)
      return bot ? demoNeedsYouByChat(bot, itemAsks[bot.bot.id] ?? []) : new Map()
    },
    async listItemAsks(botId, itemsChatId) {
      return (itemAsks[botId] ?? []).filter(
        (ask) =>
          ask.state === 'pending' &&
          (itemsChatId === null || DEMO_ITEM_CHATS[ask.itemUid] === itemsChatId)
      )
    },
    async answer(chatId, prompt, pick) {
      const build = podAnswerRequest(prompt, pick)
      if (!build.ok) {
        return { status: 'rejected', message: demoJa.checkChoices }
      }
      if (prompt.kind === 'item-ask' && build.request.method === 'bots.items.owner.comment') {
        const asks = Object.values(itemAsks).find((list) =>
          list.some((ask) => ask.id === prompt.id)
        )
        const at = asks?.findIndex((ask) => ask.id === prompt.id) ?? -1
        if (!asks || at === -1 || asks[at]?.state !== 'pending') {
          return { status: 'rejected', message: demoJa.itemChanged }
        }
        const answered = podPromptAnsweredLocally(prompt, pick)
        if (answered.kind === 'item-ask') {
          asks[at] = answered
        }
        const itemChat = DEMO_ITEM_CHATS[prompt.itemUid] ?? chatId
        publish(itemChat)
        const words = build.request.fields.text
        streamReply(
          itemChat,
          `#${prompt.itemNumber} の回答「${words}」を受け取りました。この内容で進めます。`
        )
        return { status: 'accepted' }
      }
      const found = findChat(chatId)
      const index = found?.chat.messages.findIndex((message) => message.id === prompt.id) ?? -1
      if (!found || index === -1) {
        return { status: 'rejected', message: demoJa.missingQuestion }
      }
      found.chat.messages[index] = podPromptAnsweredLocally(prompt, pick)
      found.chat.thread = { ...found.chat.thread, live: 'idle' }
      publish(chatId)
      const picked =
        prompt.kind === 'approval'
          ? prompt.options.find(
              (option) => option.id === pick.optionIds[POD_APPROVAL_DECISION]?.[0]
            )
          : prompt.questions[0]?.options.find((option) =>
              (pick.optionIds[prompt.questions[0]?.id ?? ''] ?? []).includes(option.id)
            )
      streamReply(chatId, `「${picked?.label ?? '選択'}」で進めます。完了したら報告します。`)
      return { status: 'accepted' }
    },
    readImage(path, _workspaceId, signal) {
      // A short wait, as a host read takes, so the bubble's loading state shows; an abort ends it.
      return new Promise((resolve) => {
        signal?.addEventListener('abort', () => resolve(null), { once: true })
        schedule(
          () =>
            resolve(signal?.aborted ? null : (DEMO_HOST_IMAGES[path] ?? uploads.get(path) ?? null)),
          delay * 4
        )
      })
    },
    readVisual: demoReadVisual,
    // A desktop picture takes a moment over the link, as a host image does.
    readBotAvatar: demoReadBotAvatar(schedule, delay * 4),
    ...demoUsageFacade(options.usage ?? 'normal', now, schedule)
  }
}
