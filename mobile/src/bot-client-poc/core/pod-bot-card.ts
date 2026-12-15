import { cardJa } from '../locales/pod-bot-card-ja'
import type { BotAgent } from '../../../../src/shared/bot-types'
import { structuredAgentSessionStatusBlock } from '../../../../src/shared/agent-session/view/structured-agent-session-status-block'
import type { AgentJournalItemBody } from '../../../../src/shared/agent-session/journal/agent-session-journal-types'
import { readAutomationRunMessage } from '../../../../src/shared/automations/automation-run-message'
import { automationHookId } from '../../../../src/shared/automation-event-triggers'
import type { AutomationScheduleDescriptor } from '../../../../src/shared/automations/scheduling/automation-schedules'
import { botAutomationWhenParts } from '../../../../src/shared/bots/bot-automation-when'
import { CONNECTOR_OFFER_NAMES } from '../../../../src/shared/bots/bot-connector-offer'
import type { BotCreateOfferRecord } from '../../../../src/shared/bots/bot-proposal'
import { redactSecretLike } from '../../../../src/shared/crash-reporting/crash-report-redaction'
import {
  nativeChatBotCardOf,
  type NativeChatBlockBotCard
} from '../../../../src/shared/native-chat/bot-cards/native-chat-bot-card-kind'

export type PodBotCard = {
  heading: string
  title: string
  detail?: string
  hookId?: string
  offer?: BotCreateOfferRecord
}

export type PodBotCardMessage = PodBotCard & { kind: 'bot-card'; id: string; at: number }

export function cardText(text: string): string {
  return redactSecretLike(text.replace(/https?:\/\/\S+/gi, '［URL 非表示］'))
}

function scheduleLabel(schedule: AutomationScheduleDescriptor): string {
  switch (schedule.kind) {
    case 'invalid':
    case 'custom':
      return '指定の日時に実行'
    case 'hourly':
      return `毎時${schedule.minute}分`
    case 'daily':
    case 'weekdays':
    case 'weekly': {
      const day =
        schedule.kind === 'weekly'
          ? `毎週${'日月火水木金土'[schedule.dayOfWeek]}曜`
          : schedule.kind === 'weekdays'
            ? '平日'
            : '毎日'
      return `${day} ${schedule.hour}:${String(schedule.minute).padStart(2, '0')}`
    }
  }
}

const desktop = cardJa.setup

function statusCard(card: NativeChatBlockBotCard): PodBotCard {
  const { kind, value } = card
  switch (kind) {
    case 'connectorOffer': {
      const source = value.source === 'webhook' ? 'Webhook' : CONNECTOR_OFFER_NAMES[value.source]
      return {
        heading: value.signIn ? cardJa.signIn : value.addAccess ? cardJa.add : cardJa.connect,
        title: value.workspace ? `${source} · ${cardText(value.workspace)}` : source,
        detail: desktop
      }
    }
    case 'createOffer': {
      const p = value.proposal
      const detail = [p.purpose, p.watches, p.does, p.reports, ...(p.automations ?? [])]
        .filter(Boolean)
        .join('\n')
      const title = cardText(p.name)
      const review =
        p.destination ||
        p.worktrees?.length ||
        p.templateId ||
        title !== p.name ||
        cardText(detail) !== detail
      return {
        heading: cardJa.offer,
        title,
        detail: review ? `${cardText(detail)}\n${desktop}` : detail,
        ...(!review ? { offer: value } : {})
      }
    }
    case 'googleSetup':
      return { heading: cardJa.connect, title: cardJa.google, detail: desktop }
    case 'composioSetup':
      return {
        heading: cardJa.connect,
        title: cardText(value.trigger?.name ?? value.app?.name ?? 'Composio'),
        detail: desktop
      }
    case 'importPlan':
      return {
        heading: cardJa.plan,
        title: cardText(value.name),
        detail: `${value.items.length} 件の内容を${cardJa.review}`
      }
    case 'importDone':
      return { heading: cardJa.imported, title: cardText(value.name) }
    case 'memoryUpdated':
      return { heading: cardJa.memory, title: cardJa.remembered }
    case 'botRequest':
      return {
        heading: value.refusal
          ? cardJa.notSent
          : value.purpose === 'question'
            ? cardJa.question
            : cardJa.handoff,
        title: cardText(value.toBotName),
        detail: cardText(value.subject)
      }
    case 'sentSessionRequest':
      return {
        heading: value.purpose === 'question' ? cardJa.question : cardJa.handoff,
        title: cardText(value.recipient),
        detail: cardText(value.subject)
      }
  }
}

export function podBotCard(body: AgentJournalItemBody): PodBotCard | null {
  switch (body.kind) {
    case 'message': {
      const run =
        body.role === 'user' &&
        body.origin === 'automation-run' &&
        readAutomationRunMessage(body.automationRun)
      return run ? { heading: cardJa.started, title: cardText(run.automation.name) } : null
    }
    case 'status': {
      const card = nativeChatBotCardOf(structuredAgentSessionStatusBlock(body))
      return card && statusCard(card)
    }
    case 'tool-added':
      return { heading: cardJa.added, title: cardText(body.tool.name) }
    case 'automation-run-not-started':
      return { heading: cardJa.failed, title: cardText(body.run.automation.name) }
    case 'wait-ended':
      return {
        heading: body.ending.kind === 'expired' ? cardJa.expired : cardJa.ended,
        title: cardText(body.automation.name)
      }
    case 'automation-saved': {
      const a = body.automation
      const hookId = !a.once && automationHookId(a)
      const when = botAutomationWhenParts(a).map((part) =>
        part.kind === 'schedule'
          ? scheduleLabel(part.schedule)
          : part.trigger.source === 'webhook'
            ? cardJa.webhook
            : `${part.trigger.source} · ${part.trigger.event}`
      )
      if (a.enabled === false) {
        when.push(cardJa.paused)
      }
      return {
        heading: a.once ? cardJa.once : body.change === 'updated' ? cardJa.updated : cardJa.saved,
        title: cardText(a.name),
        detail: cardText(when.join(' · ')),
        ...(hookId ? { hookId } : {})
      }
    }
    default:
      return null
  }
}

export type PodWebhookResult =
  | { status: 'ready'; name: string }
  | {
      status:
        | 'gone'
        | 'denied'
        | 'offline'
        | 'failed'
        | 'pending'
        | 'clipboard'
        | 'copied'
        | 'update'
        | 'unavailable'
    }

export type PodBotCreateResult = 'created' | 'review'

export type PodCardActions = {
  webhook(
    botId: string,
    hookId: string,
    copy?: { wanted: () => boolean; write: (text: string) => Promise<boolean> }
  ): Promise<PodWebhookResult>
  create(
    offer: BotCreateOfferRecord,
    agent: BotAgent,
    wanted: () => boolean
  ): Promise<PodBotCreateResult>
}
