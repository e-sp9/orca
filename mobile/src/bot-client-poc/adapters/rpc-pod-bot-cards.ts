import { proposalCreateParams } from '../../../../src/shared/bots/bot-proposal'
import { webhookCardShows } from '../../../../src/shared/bots/webhook-card-view'
import { botCreate } from '../../bots/bot-sheet-operations'
import { readNewBotAgentChoices } from '../../bots/new-bot-host-reads'
import { webhookReplyErrorCode } from '../../bots/webhooks/mobile-webhook-copy'
import { WEBHOOK_WRITE } from '../../bots/webhooks/mobile-webhook-operations'
import {
  webhookCardRead,
  webhookKeyReveal
} from '../../session/native-chat/transcript/bot-cards/mobile-bot-card-operations'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import { cardText, type PodCardActions, type PodWebhookResult } from '../core/pod-bot-card'

function refused(error: { code: string; message: string }): PodWebhookResult {
  // The dispatcher wraps plain Error('webhook_not_found') in runtime_error.
  const code = error.code === 'runtime_error' ? error.message : error.code
  if (code === 'unauthorized' || code === 'permission_denied') {
    return { status: 'denied' }
  }
  switch (webhookReplyErrorCode(code)) {
    case 'webhook_not_found':
      return { status: 'gone' }
    case 'host_offline':
      return { status: 'offline' }
    case 'host_needs_update':
      return { status: 'update' }
    case 'webhooks_unavailable':
      return { status: 'unavailable' }
    case 'failed':
      return { status: 'failed' }
  }
}

export function rpcPodBotCards(client: RpcClient): PodCardActions {
  return {
    async webhook(botId, hookId, copy) {
      const epoch = client.getGeneration?.()
      const connected = () =>
        client.getState() === 'connected' && client.getGeneration?.() === epoch
      if (!connected()) {
        return { status: 'offline' }
      }
      try {
        const reply = await webhookCardRead.request(client, { hookId }, WEBHOOK_WRITE)
        if (!reply.ok) {
          return refused(reply.error)
        }
        const hook = webhookCardRead.interpret(reply)
        if (hook.hookId !== hookId || webhookCardShows('ready', botId, hook.botId) !== 'card') {
          return { status: 'denied' }
        }
        if (!copy) {
          return { status: 'ready', name: cardText(hook.automationName) }
        }
        if (hook.state === 'pending') {
          return { status: 'pending' }
        }
        if (hook.state === 'orphaned') {
          return { status: 'gone' }
        }
        if (!connected() || !copy.wanted()) {
          return { status: 'offline' }
        }
        const reveal = await webhookKeyReveal.request(client, { hookId }, WEBHOOK_WRITE)
        if (!reveal.ok) {
          return refused(reveal.error)
        }
        if (!connected() || !copy.wanted()) {
          return { status: 'offline' }
        }
        const { url } = webhookKeyReveal.interpret(reveal)
        if (!url.startsWith(`${hook.url}/`) || url.length <= hook.url.length + 1) {
          return { status: 'failed' }
        }
        return { status: (await copy.write(url)) ? 'copied' : 'clipboard' }
      } catch {
        return { status: connected() ? 'failed' : 'offline' }
      }
    },
    async create(offer, fallbackAgent, wanted) {
      const { botId, offerId, proposal } = offer
      const asked = proposal.agent
      const agent = asked ?? fallbackAgent
      if (asked) {
        const epoch = client.getGeneration?.()
        const choices = await readNewBotAgentChoices(client)
        if (
          choices.failed ||
          !choices.agents.includes(asked) ||
          choices.unavailable?.[asked] !== undefined ||
          client.getGeneration?.() !== epoch
        ) {
          return 'review'
        }
      }
      if (!wanted()) {
        return 'review'
      }
      const params = proposalCreateParams(proposal, agent, {
        templatePackages: false,
        fromOffer: { botId, offerId }
      })
      const reply = await botCreate.request(client, params, { failWhenDisconnected: true })
      botCreate.interpret(reply)
      return 'created'
    }
  }
}
