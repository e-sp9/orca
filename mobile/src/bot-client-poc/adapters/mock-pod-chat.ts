// An in-memory host for previews and tests: same interface as the RPC adapter, with a streamed
// reply so the UI's streaming path is exercised without a desktop. Demo data is generic on purpose.
import type { PodChatFacade, PodTranscriptListener } from '../core/pod-chat-facade'
import {
  POD_APPROVAL_DECISION,
  podAnswerRequest,
  podPromptAnsweredLocally
} from '../core/pod-ask-answer'
import type { PodHostLink, PodTranscript } from '../core/pod-chat-model'
import { DEMO_VISUAL, demoBots, type MockBot, type MockChat } from './mock-pod-chat-demo-data'

export type MockPodChatOptions = {
  now?: () => number
  /** Delay between streamed reply chunks; 0 streams synchronously (tests). */
  streamDelayMs?: number
  schedule?: (run: () => void, ms: number) => void
}

export function createMockPodChat(options: MockPodChatOptions = {}): PodChatFacade {
  const now = options.now ?? Date.now
  const delay = options.streamDelayMs ?? 90
  const schedule =
    options.schedule ??
    ((run: () => void, ms: number) => {
      if (ms <= 0) {
        run()
      } else {
        setTimeout(run, ms)
      }
    })
  const bots = demoBots(now())
  const listeners = new Map<string, Set<PodTranscriptListener>>()
  const uploads = new Map<string, string>()
  let nextId = 1

  const host: PodHostLink = {
    hostId: 'mock',
    name: 'demo-desktop',
    path: 'mock',
    state: 'connected'
  }

  const findChat = (chatId: string): { bot: MockBot; chat: MockChat } | null => {
    for (const bot of bots) {
      const chat = bot.chats.find((each) => each.thread.chatId === chatId)
      if (chat) {
        return { bot, chat }
      }
    }
    return null
  }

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
    found.bot.bot = {
      ...found.bot.bot,
      needsYou: found.bot.chats.reduce(
        (sum, chat) =>
          sum +
          chat.messages.filter(
            (message) =>
              (message.kind === 'ask' || message.kind === 'approval') && message.state === 'pending'
          ).length,
        0
      ),
      working: found.bot.chats.some((chat) => chat.replying),
      lastActiveAt: now()
    }
    listeners.get(chatId)?.forEach((listener) => listener(view(chatId, found.chat)))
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
        found.bot.bot = { ...found.bot.bot, preview: reply }
        found.chat.thread = { ...found.chat.thread, preview: reply, live: 'idle' }
      }
      publish(chatId)
      if (!done) {
        schedule(() => step(Math.min(reply.length, shown + 6)), delay)
      }
    }
    schedule(() => step(6), delay)
  }

  return {
    source: 'mock',
    getHost: () => host,
    subscribeHost: () => () => {},
    async listBots() {
      return bots.map((each) => ({ ...each.bot }))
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
      const chatId = `${botId}:t${nextId++}`
      bot.chats.push({
        thread: {
          chatId,
          title: '新しいチャット',
          home: false,
          live: 'idle',
          lastActiveAt: now(),
          preview: null,
          closed: false
        },
        replying: false,
        messages: []
      })
      return chatId
    },
    openTranscript(chatId, listener, onError) {
      const found = findChat(chatId)
      if (!found) {
        onError('チャットが見つかりません')
        return () => {}
      }
      const set = listeners.get(chatId) ?? new Set()
      set.add(listener)
      listeners.set(chatId, set)
      listener(view(chatId, found.chat))
      return () => {
        set.delete(listener)
      }
    },
    async uploadImage(chatId, image) {
      const path = `/mock/${chatId}/attachments/${nextId++}-${image.name}`
      uploads.set(path, `data:image/png;base64,${image.base64}`)
      return path
    },
    async send(chatId, message) {
      const found = findChat(chatId)
      if (!found) {
        return { status: 'rejected', message: 'チャットが見つかりません' }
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
    async answer(chatId, prompt, pick) {
      const build = podAnswerRequest(prompt, pick)
      if (!build.ok) {
        return { status: 'rejected', message: '選択内容を確認してください' }
      }
      const found = findChat(chatId)
      const index = found?.chat.messages.findIndex((message) => message.id === prompt.id) ?? -1
      if (!found || index === -1) {
        return { status: 'rejected', message: 'この質問は見つかりません' }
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
    async readVisual(_chatId, file) {
      return { kind: 'ready', html: DEMO_VISUAL(file.replace(/\.html$/, '')) }
    }
  }
}
