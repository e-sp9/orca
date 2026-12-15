import { cardJa } from '../locales/pod-bot-card-ja'
import { createMarkdownFenceTracker } from '../../../../src/shared/markdown/markdown-fence-scanner'
import {
  NATIVE_CHAT_VISUAL_MAX_PER_MESSAGE,
  parseNativeChatWebhookDirectiveLine,
  parseNativeChatVisualDirectiveLine
} from '../../../../src/shared/native-chat/visuals/native-chat-visual-directive'
import type { AgentJournalRenderItem } from '../../../../src/shared/agent-session/journal/agent-session-journal-types'
import type { PodMessage } from './pod-chat-model'
export function textAndVisuals(
  item: Pick<AgentJournalRenderItem, 'itemId' | 'observedAt'>,
  role: 'user' | 'assistant',
  blockIndex: number,
  text: string
): PodMessage[] {
  const out: PodMessage[] = []
  const kept: string[] = []
  const fence = createMarkdownFenceTracker()
  let visualIndex = 0
  for (const line of text.split('\n')) {
    const code = fence.consume(line.trimEnd()) || fence.insideFence
    const hook = role === 'assistant' && !code ? parseNativeChatWebhookDirectiveLine(line) : null
    if (hook) {
      out.push({
        kind: 'bot-card',
        id: `${item.itemId}:${blockIndex}:hook:${out.length}`,
        at: item.observedAt,
        heading: 'Webhook',
        title: cardJa.webhook,
        hookId: hook.hookId
      })
      continue
    }
    const visual = role === 'assistant' && !code ? parseNativeChatVisualDirectiveLine(line) : null
    if (visual) {
      if (visualIndex >= NATIVE_CHAT_VISUAL_MAX_PER_MESSAGE) {
        continue
      }
      out.push({
        kind: 'visual',
        id: `${item.itemId}:${blockIndex}:visual:${visualIndex}`,
        file: visual.file,
        title: visual.title,
        at: item.observedAt
      })
      visualIndex += 1
    } else {
      kept.push(line)
    }
  }
  const rawBody = kept.join('\n')
  let body = rawBody.trim()
  if (!body) {
    return out
  }
  if (role === 'assistant') {
    const markdown = rawBody.replace(/^(?:[^\S\r\n]*[\r\n])+/, '')
    if (/^(?: {4}| *\t)/.test(markdown)) {
      body = markdown.trimEnd()
    }
  }
  return [
    {
      kind: 'text',
      id: `${item.itemId}:${blockIndex}`,
      role,
      text: body,
      at: item.observedAt,
      streaming: false
    },
    ...out
  ]
}
