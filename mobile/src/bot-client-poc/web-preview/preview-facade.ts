// The demo host as the web preview asks for it in its query (see main.tsx): refused or unknown
// sends and answers, a failing bot list, many past chats, a host that is away or has no bots, a
// slow new chat, and the AI usage it reports (`usage=`).
import { previewReply } from './preview-reply'
import { demoJa } from '../locales/pod-demo-ja'
import { mockPodAlertHost } from '../adapters/mock-pod-alerts'
import { createMockPodChat } from '../adapters/mock-pod-chat'
import { podDemoUsageScenario } from '../adapters/mock-pod-chat-demo-usage'
import type { PodChatFacade } from '../core/pod-chat-facade'
import { POD_SWITCH_INTERRUPTED, PodReadError } from '../core/pod-read-recovery'

/** The demo host as the preview asked for it: away, with no bots, or slow to start a chat. */
export function previewFacade(params: URLSearchParams): PodChatFacade {
  const facade = demoFacade(params)
  const host = params.get('host')
  const link =
    host === 'reconnecting' || host === 'offline'
      ? mockPodAlertHost(Date.now, false, host === 'offline' ? 'disconnected' : host)
      : null
  const slow = params.has('slowStart')
  const botLimit = params.has('bots') ? Number(params.get('bots')) : Number.NaN
  return {
    ...facade,
    ...(link
      ? { getHost: link.getHost, subscribeHost: link.subscribeHost, reconnect: link.reconnect }
      : {}),
    ...(Number.isInteger(botLimit) && botLimit >= 0
      ? { listBots: async () => (await facade.listBots()).slice(0, botLimit) }
      : {}),
    ...(slow
      ? {
          startThread: async (botId: string) => {
            await new Promise((resolve) => setTimeout(resolve, 2500))
            return facade.startThread(botId)
          }
        }
      : {})
  }
}

/** The demo host, with sends refused after a short wait when the preview asks for it. */
function demoFacade(params: URLSearchParams): PodChatFacade {
  const mock = createMockPodChat({
    replyFrames: previewReply(params.get('reply')),
    conn: params.get('conn') ?? undefined,
    demoAlerts: params.get('demo') === '1' && params.get('alerts') === '1',
    needs: params.get('needs') === 'elsewhere' ? 'elsewhere' : undefined,
    usage: podDemoUsageScenario(params.get('usage'))
  })
  const many: Partial<PodChatFacade> =
    params.get('threads') === 'many'
      ? {
          listThreads: async (botId) => [
            ...(await mock.listThreads(botId)),
            ...Array.from({ length: 24 }, (_, index) => ({
              chatId: `${botId}:extra-${index}`,
              itemsChatId: `${botId}:extra-${index}`,
              title: demoJa.pastChat(index + 1),
              home: false,
              live: 'idle' as const,
              lastActiveAt: Date.now() - (index + 2) * 86_400_000,
              preview: 'プレビュー用の過去の会話',
              closed: false,
              // Past chats as a host lists them: their tabs closed, so they wait in the history.
              origin: 'side' as const,
              tab: false
            }))
          ]
        }
      : {}
  const answer = params.get('answer')
  if (answer === 'reject' || answer === 'unknown') {
    let checking = false
    return {
      ...mock,
      ...many,
      answer: async () => {
        await new Promise((resolve) => setTimeout(resolve, 1200))
        checking = answer === 'unknown'
        return checking
          ? { status: 'unknown' }
          : { status: 'rejected', message: demoJa.answerFailed }
      },
      openTranscript: (chatId, listener, onError) => {
        if (!checking) {
          return mock.openTranscript(chatId, listener, onError)
        }
        let unsubscribe: (() => void) | undefined
        const timer = setTimeout(() => {
          checking = false
          unsubscribe = mock.openTranscript(chatId, listener, onError)
        }, 2500)
        return () => {
          clearTimeout(timer)
          unsubscribe?.()
        }
      }
    }
  }
  const fail = params.get('fail')
  if (fail === 'bots' || fail === 'bots-later') {
    // The headless check flips this to let the next read answer (a retry, a pull).
    const control = { botsFailing: fail === 'bots' }
    Object.assign(window, { podPreview: control })
    return {
      ...mock,
      ...many,
      listBots: async () => {
        await new Promise((resolve) => setTimeout(resolve, 300))
        if (control.botsFailing) {
          throw new PodReadError(POD_SWITCH_INTERRUPTED, 'RPC interrupted by connection migration')
        }
        const bots = await mock.listBots()
        control.botsFailing = fail === 'bots-later'
        return bots
      }
    }
  }
  if (fail !== 'send' && fail !== 'unknown') {
    return { ...mock, ...many }
  }
  return {
    ...mock,
    ...many,
    send: () =>
      new Promise((resolve) =>
        setTimeout(
          () =>
            resolve(
              fail === 'unknown'
                ? { status: 'unknown' }
                : { status: 'rejected', message: demoJa.disconnected }
            ),
          1500
        )
      )
  }
}
