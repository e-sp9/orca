// The host's announcements that its bots changed, over the official app's one shared runtime event
// stream: a `botsChanged` about a bot's work (its chats, a reply, a worker starting or settling)
// becomes a notice naming those bots, so the screens read just them again. The stream's own ready
// and loss pass through, so a screen reads on its own while nothing is announced.
import {
  BOT_WORK_KINDS,
  botChangeBotIds,
  botChangeConcerns,
  readBotChangeScope
} from '../../../../src/shared/bots/bot-change-scope'
import {
  subscribeSharedClientEvents,
  type SharedClientEvent,
  type SharedClientEventsClient
} from '../../transport/connection/shared-client-events'
import type { PodBotNotice } from '../core/pod-chat-facade'

/** What one event says to PodChat's screens; null for events about anything else. */
export function podBotNoticeOf(
  event: SharedClientEvent,
  interest?: 'catalog'
): PodBotNotice | null {
  if (event.type === 'ready') {
    return { kind: 'ready', replayed: 'replayed' in event && event.replayed === true }
  }
  if (event.type === 'end' || event.type === 'error') {
    return { kind: 'lost' }
  }
  if (event.type !== 'botsChanged') {
    return null
  }
  const scope = readBotChangeScope(event)
  const kinds = interest === 'catalog' ? (['bot'] as const) : BOT_WORK_KINDS
  if (!botChangeConcerns(scope, { kinds })) {
    return null
  }
  return { kind: 'changed', botIds: botChangeBotIds(scope, kinds) }
}

export function subscribeRpcPodBotChanges(
  client: SharedClientEventsClient,
  listener: (notice: PodBotNotice) => void,
  interest?: 'catalog'
): () => void {
  return subscribeSharedClientEvents(client, (event) => {
    const notice = podBotNoticeOf(event, interest)
    if (notice) {
      listener(notice)
    }
  })
}
