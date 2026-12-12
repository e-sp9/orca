import { botItemCommentFiles } from '../../../../src/shared/bots/bot-item-comment-files'
import {
  botItemCommentImages,
  type BotItem,
  type BotItemEvent
} from '../../../../src/shared/bots/bot-items'
import { botItemQuestionPairing } from '../../../../src/shared/bots/bot-item-question-answers'
import { botItemNamedAnswers } from '../../../../src/shared/bots/bot-item-answer-lines'
import type { PodMessage, PodItemAskMessage } from '../core/pod-chat-model'
import { podItemAskMessage, podOpenItemAsk, type PodOpenItemAsk } from '../core/pod-item-ask'
import { podParseMarkdown } from '../core/pod-markdown'
import { podHasMedia, podMediaTarget } from '../core/pod-media'
import { textAndVisuals } from '../core/pod-transcript-visuals'

function askCard(item: BotItem, ask: PodOpenItemAsk, event?: BotItemEvent) {
  const images = event
    ? botItemCommentImages(event.data).map(({ path, name }) => ({ path, name }))
    : []
  const card = podItemAskMessage(
    item,
    ask,
    images.filter(({ path }) => podMediaTarget(path)?.kind !== 'html')
  )
  if (card.context) {
    const rows = textAndVisuals(
      { itemId: card.id, observedAt: ask.askedAt ?? item.lastActivityAt },
      'assistant',
      0,
      card.context
    )
    card.visuals = rows
      .filter((row) => row.kind === 'visual')
      .map((row) => ({
        ...row,
        itemHeading: `#${item.number} ${item.title}`
      }))
    card.context = rows.find((row) => row.kind === 'text')?.text ?? null
  }
  const text = event?.data.text
  const files = typeof text === 'string' ? botItemCommentFiles(text).files : []
  const extra = [
    ...new Set([
      ...files,
      ...images.filter(({ path }) => podMediaTarget(path)?.kind === 'html').map(({ path }) => path)
    ])
  ].filter((path) => podMediaTarget(path) && !card.context?.includes(path))
  if (extra.length) {
    card.context = [card.context, ...extra.map((path) => `@"${path}"`)].filter(Boolean).join('\n\n')
  }
  return card
}

export type PodItemActivity = { ask: PodItemAskMessage | null; media: PodMessage[] }

export function podItemActivity(
  item: BotItem,
  events: BotItemEvent[],
  waiting: boolean
): PodItemActivity {
  const current = waiting ? podOpenItemAsk(item, events) : null
  const ask = current
    ? askCard(
        item,
        current,
        events.find((event) => event.id === current.askId)
      )
    : null
  const media: PodMessage[] = []
  const itemHeading = `#${item.number} ${item.title}`
  const { questions } = botItemQuestionPairing(item, events)
  for (const event of events) {
    if (event.kind !== 'commented' || event.id === ask?.askId || event.actor.kind !== 'bot') {
      continue
    }
    const pairing = questions.get(event.id)
    if (pairing && !pairing.waiting && pairing.answers.some(Boolean)) {
      const { shape, answers } = pairing
      const card = askCard(
        item,
        { askId: event.id, shape, open: shape.decisions.map((_, i) => i), askedAt: event.at },
        event
      )
      const answeredText: Record<string, string> = {}
      answers.forEach((reply, index) => {
        const words = reply?.data.text
        if (typeof words === 'string') {
          answeredText[String(index)] = botItemNamedAnswers(shape, words)[index] ?? words
        }
      })
      media.push({ ...card, state: 'answered', answeredText })
      continue
    }
    const itemId = `item:${item.uid}:${event.id}`
    const text = typeof event.data.text === 'string' ? event.data.text : ''
    const rows = textAndVisuals({ itemId, observedAt: event.at }, 'assistant', 0, text)
    for (const row of rows) {
      if (
        row.kind === 'visual' ||
        (row.kind === 'text' && podParseMarkdown(row.text).some(podHasMedia))
      ) {
        media.push({ ...row, itemHeading })
      }
    }
    botItemCommentImages(event.data).forEach(({ path, name }, index) => {
      const id = `${itemId}:image:${index}`
      const file = podMediaTarget(path)
      if (file?.kind === 'html') {
        media.push({
          kind: 'visual',
          itemHeading,
          id,
          at: event.at,
          title: name,
          file: file.label,
          source: { kind: 'file', path: file.path }
        })
      } else {
        media.push({
          kind: 'image',
          itemHeading,
          role: 'assistant',
          id,
          path,
          previewUri: null,
          at: event.at
        })
      }
    })
  }
  return { ask, media }
}
