// A Bot item's open ask as an in-chat A/B/C card, and the comment that answers it. The comment is
// written exactly as the official phone writes it (MobileBotItemAskCard's answerOf and the Needs you
// row's quick reply), so the host pairs it with the ask the same way.
import type { BotItem, BotItemEvent } from '../../../../src/shared/bots/bot-items'
import type { BotItemQuestionShape } from '../../../../src/shared/bots/bot-item-ask'
import { botItemAnswersText } from '../../../../src/shared/bots/bot-item-answer-lines'
import { botItemWaitingAsk } from '../../../../src/shared/bots/bot-item-question-answers'
import type { PodItemAskMessage, PodPromptPick } from './pod-chat-model'
import { podValidTime } from './pod-time'

/**
 * The ask still waiting on the owner: `open` are its unanswered line indexes. `askedAt` is when the
 * ask's own event was said, null when that event wasn't read (the item list alone doesn't say).
 */
export type PodOpenItemAsk = {
  askId: string
  shape: BotItemQuestionShape
  open: readonly number[]
  askedAt: number | null
}

/** When the ask was said: its event's time. Never the item's last activity, which later comments move. */
function askedAtOf(events: readonly BotItemEvent[], askId: string): number | null {
  return podValidTime(events.find((event) => event.id === askId)?.at)
}

/**
 * The item's ask still waiting on the owner, and its unanswered lines; the item's own copy of its
 * question stands in until its event is read. The same rule as the official item card's
 * `botItemOpenAsk` (mobile/src/bots/items/MobileBotItemAskCard.tsx), kept here because that one
 * lives in a UI module; re-check it when upstream changes that function.
 */
export function podOpenItemAsk(
  item: BotItem,
  events: readonly BotItemEvent[]
): PodOpenItemAsk | null {
  const waiting = botItemWaitingAsk(item, events)
  if (waiting) {
    const open = waiting.answers.flatMap((answer, index) => (answer ? [] : [index]))
    return open.length > 0
      ? {
          askId: waiting.askId,
          shape: waiting.shape,
          open,
          askedAt: askedAtOf(events, waiting.askId)
        }
      : null
  }
  const { question } = item
  if (
    item.status === 'needs_you' &&
    !question?.decisions?.length &&
    (!item.waitingAsk || item.waitingAsk === question?.eventId)
  ) {
    const askId = question?.eventId ?? `note:${item.uid}:${item.version}`
    return {
      askId,
      askedAt: askedAtOf(events, askId),
      open: [0],
      shape: { body: question?.text ?? '', decisions: [{ question: '', replies: [] }] }
    }
  }
  const decisions = question?.decisions
  if (
    item.status !== 'needs_you' ||
    !question ||
    !decisions?.length ||
    events.some((event) => event.id === question.eventId)
  ) {
    return null
  }
  // The ask's event isn't among those read, so its time is unknown.
  return {
    askId: question.eventId,
    shape: { body: '', decisions },
    open: decisions.map((_, index) => index),
    askedAt: null
  }
}

export function podItemAskMessage(
  item: Pick<BotItem, 'uid' | 'number' | 'title'> & { chat?: { id: string } },
  ask: PodOpenItemAsk,
  images: readonly { path: string; name: string }[] = []
): PodItemAskMessage {
  const lines = ask.shape.decisions.map((decision) => ({
    question: decision.question,
    replies: decision.replies.map((reply) => ({
      label: reply.label,
      detail: reply.detail ?? null,
      recommended: reply.recommended
    })),
    multi: decision.multi === true
  }))
  return {
    kind: 'item-ask',
    id: `item:${item.uid}:${ask.askId}`,
    itemUid: item.uid,
    itemNumber: item.number,
    itemTitle: item.title,
    chatId: item.chat?.id ?? null,
    askId: ask.askId,
    context: ask.shape.body.trim() || null,
    lines,
    openLines: [...ask.open],
    questions: ask.open.flatMap((index) => {
      const line = lines[index]
      return line
        ? [
            {
              id: String(index),
              question: line.question,
              header: null,
              options: line.replies.map((reply, at) => ({
                id: String(at),
                label: reply.label,
                description: reply.detail,
                recommended: reply.recommended,
                intent: 'neutral' as const
              })),
              multiSelect: line.multi,
              // Every item ask takes the owner's own words ("Other…"), as the official card offers.
              allowsFreeText: true,
              // Lines left unanswered close as skipped once one line is answered.
              skippable: ask.open.length > 1
            }
          ]
        : []
    }),
    images: [...images],
    state: 'pending',
    answered: {},
    // Where the card sits in the chat: when it was asked, or unknown (placed last), never later.
    at: ask.askedAt
  }
}

function itemShape(prompt: PodItemAskMessage): BotItemQuestionShape {
  return {
    body: prompt.context ?? '',
    decisions: prompt.lines.map((line) => ({
      question: line.question,
      replies: line.replies.map((reply) => ({
        label: reply.label,
        ...(reply.detail ? { detail: reply.detail } : {}),
        recommended: reply.recommended
      })),
      ...(line.multi ? { multi: true as const } : {})
    }))
  }
}

function fnv1a(value: string): string {
  let hash = 0x811c9dc5
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(36)
}

/** The `bots.items.owner.comment` fields an answer posts; the adapter drops those the host can't take. */
export type PodItemComment = {
  item: string
  text: string
  /** The ask it answers (`BOTS_ITEM_COMMENT_QUESTION_ID_RUNTIME_CAPABILITY`). */
  questionId: string
  /** Open lines it leaves unanswered (`BOTS_ITEM_COMMENT_SKIPPED_RUNTIME_CAPABILITY`). */
  skipped: number[]
  /** The same answer to the same ask is one comment, however often it is sent again
   *  (`BOTS_ITEM_COMMENT_REQUEST_ID_RUNTIME_CAPABILITY`). */
  requestId: string
}

export function podItemAnswerComment(
  prompt: PodItemAskMessage,
  pick: PodPromptPick
): { ok: true; comment: PodItemComment } | { ok: false; reason: 'not-pending' | 'invalid-pick' } {
  if (prompt.state !== 'pending') {
    return { ok: false, reason: 'not-pending' }
  }
  const shape = itemShape(prompt)
  const answers = shape.decisions.map((): string | null => null)
  let onlyReply: number | null = null
  let picked = 0
  for (const index of prompt.openLines) {
    const line = prompt.lines[index]
    if (!line) {
      continue
    }
    const ids = pick.optionIds[String(index)] ?? []
    const replies = ids.map((id) => (/^\d+$/.test(id) ? line.replies[Number(id)] : undefined))
    if (replies.some((reply) => reply === undefined) || (!line.multi && ids.length > 1)) {
      return { ok: false, reason: 'invalid-pick' }
    }
    const other = pick.freeText?.[String(index)]?.trim() ?? ''
    const words = [...replies.map((reply) => reply!.label), other].filter(Boolean).join(', ')
    answers[index] = words || null
    if (words) {
      picked += 1
      onlyReply = ids.length === 1 && !other ? Number(ids[0]) : null
    }
  }
  if (picked === 0) {
    return { ok: false, reason: 'invalid-pick' }
  }
  // One question takes the words alone, as a quick reply sends them.
  const text = shape.decisions.length > 1 ? botItemAnswersText(shape, answers) : (answers[0] ?? '')
  const oneTap = shape.decisions.length === 1 && picked === 1 && onlyReply !== null
  return {
    ok: true,
    comment: {
      item: prompt.itemUid,
      text,
      questionId: prompt.askId,
      skipped: prompt.openLines.filter((index) => !answers[index]),
      requestId: oneTap
        ? `needs-you:${prompt.askId}:${onlyReply}`
        : `pod-chat:${prompt.askId}:${fnv1a(text)}`
    }
  }
}
