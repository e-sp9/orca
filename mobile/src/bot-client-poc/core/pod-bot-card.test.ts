import { expect, it } from 'vitest'
import type {
  AgentJournalItemBody,
  AgentJournalRenderItem
} from '../../../../src/shared/agent-session/journal/agent-session-journal-types'
import { connectorOfferBody } from '../../../../src/shared/bots/bot-connector-offer'
import { botCreateOfferBody } from '../../../../src/shared/bots/bot-proposal'
import { botImportDoneBody, botImportPlanBody } from '../../../../src/shared/bots/bot-import-cards'
import { botMemoryUpdatedNoteBody } from '../../../../src/shared/bots/bot-memory-updated-note'
import { botRequestCardBody } from '../../../../src/shared/bots/bot-request-card'
import { composioSetupCardBody } from '../../../../src/shared/composio/composio-setup-card'
import { googleSetupCardBody } from '../../../../src/shared/google/google-setup-card'
import { sentSessionRequestBody } from '../../../../src/shared/native-chat/transcript/events/sent-session-request'
import { EVENT_ONLY_SCHEDULE } from '../../../../src/shared/automation-event-triggers'
import { podBotCard } from './pod-bot-card'
import { projectPodMessages } from './pod-transcript'

function project(...bodies: AgentJournalItemBody[]) {
  const items = new Map<string, AgentJournalRenderItem>()
  for (const [sequence, body] of bodies.entries()) {
    const itemId = String(sequence)
    items.set(itemId, { itemId, revision: 1, sequence, observedAt: 100, body })
  }
  return projectPodMessages(items).messages
}

const hookId = 'wh_DemoCardOnly0001'
const directive = '::orca-webhook{hook="wh_DemoCardOnly0001"}'

it.each([
  [
    'importPlan',
    botImportPlanBody({
      botId: 'a',
      app: '旧アプリ',
      name: '調査ボット',
      items: [{ group: 'comes', what: '記憶', why: '調査を続けるため' }]
    }),
    {
      heading: 'ボットの引き継ぎ案',
      title: '調査ボット',
      detail: '1 件の内容をパソコンの Orca で確認してください。'
    }
  ],
  [
    'importDone',
    botImportDoneBody({
      botId: 'a',
      app: '旧アプリ',
      name: '調査ボット',
      created: [],
      stayed: [],
      paused: 0
    }),
    { heading: '引き継ぎ完了', title: '調査ボット' }
  ],
  [
    'googleSetup',
    googleSetupCardBody({ botId: 'a', runId: 'one', card: 'connect' }),
    {
      heading: 'サービス連携',
      title: 'Google の設定',
      detail: 'パソコンの Orca で設定してください。'
    }
  ],
  [
    'composioSetup',
    composioSetupCardBody({ botId: 'a', card: 'connect', app: { slug: 'slack', name: 'Slack' } }),
    { heading: 'サービス連携', title: 'Slack', detail: 'パソコンの Orca で設定してください。' }
  ],
  [
    'botRequest',
    botRequestCardBody({
      toBotId: 'b',
      toBotName: '調査ボット',
      purpose: 'question',
      subject: '料金の確認',
      messageId: 'mail'
    }),
    { heading: '質問先', title: '調査ボット', detail: '料金の確認' }
  ],
  [
    'sentSessionRequest',
    sentSessionRequestBody({ purpose: 'handoff', recipient: '調査ボット', subject: '料金の確認' }),
    { heading: '依頼先', title: '調査ボット', detail: '料金の確認' }
  ],
  [
    'memoryUpdated',
    botMemoryUpdatedNoteBody({
      botId: 'a',
      added: ['料金'],
      removed: [],
      topics: [],
      otherChanges: 0
    }),
    { heading: 'メモリ', title: 'ボットが記憶を更新しました' }
  ]
] as const)('projects %s into Japanese card copy', (_kind, body, expected) => {
  expect(podBotCard(body)).toEqual(expected)
})

it('keeps public card fields without carrying raw status, tool output or webhook URLs into the timeline', () => {
  const hidden = 'https://example.invalid/webhook/demo-only'
  const connector = connectorOfferBody({ botId: 'a', source: 'slack' }, 'A')
  const messages = project(
    {
      kind: 'tool-call',
      name: 'shell',
      state: 'completed',
      input: directive,
      output: { head: hidden, byteLength: hidden.length, digest: 'demo', truncated: false }
    },
    { kind: 'status', text: directive },
    { ...connector, text: hidden },
    {
      kind: 'automation-saved',
      change: 'created',
      automation: {
        id: 'one',
        name: `通知 ${hidden}`,
        workspaceId: null,
        enabled: true,
        updatedAt: 1,
        nextRunAt: 1,
        ...EVENT_ONLY_SCHEDULE,
        on: [{ id: 'wh-wh_DemoCardOnly0001', source: 'webhook', event: 'call' }]
      }
    },
    botCreateOfferBody(
      { botId: 'a', offerId: 'offer', offeredAt: 0, proposal: { name: 'Demo', purpose: 'Test' } },
      'A'
    )
  )
  expect(messages).toMatchObject([
    { kind: 'bot-card', title: 'Slack' },
    { kind: 'bot-card', hookId },
    { kind: 'bot-card', offer: { offerId: 'offer' } }
  ])
  expect(JSON.stringify(messages)).not.toContain(hidden)
})

it('accepts whole webhook lines from the assistant only outside code', () => {
  const text = `~~~\n${directive}\n~~~`
  expect(
    project(
      { kind: 'message', role: 'user', blocks: [{ type: 'text', text: directive }] },
      {
        kind: 'message',
        role: 'assistant',
        blocks: [{ type: 'text', text: `${text}\n${directive}` }]
      }
    )
  ).toMatchObject([
    { kind: 'text', text: directive },
    { kind: 'text', text },
    { kind: 'bot-card', hookId }
  ])
})

it('keeps the scheduled run name but never its instructions', () => {
  const automation = {
    id: 'daily',
    name: '朝の確認',
    workspaceId: null,
    enabled: true,
    updatedAt: 1,
    nextRunAt: 1,
    dtstart: 1,
    rrule: 'FREQ=DAILY;BYHOUR=9;BYMINUTE=30'
  }
  const messages = project(
    { kind: 'automation-saved', change: 'updated', automation },
    {
      kind: 'message',
      role: 'user',
      origin: 'automation-run',
      blocks: [{ type: 'text', text: 'internal' }],
      automationRun: { automation, runId: 'first', trigger: 'scheduled', instructionsLength: 8 }
    }
  )
  expect(messages).toMatchObject([
    { kind: 'bot-card', detail: '毎日 9:30' },
    { kind: 'bot-card', title: '朝の確認' }
  ])
  expect(JSON.stringify(messages)).not.toContain('internal')
})
