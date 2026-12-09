// A settled card (answered, approved, sent back, cancelled) folded to what matters afterwards: what
// was asked, how it ended, and the answer or decision in a line or two. The chat shows this instead
// of the whole card; the card's own body opens from it on a tap.
import { podChoiceKey } from './pod-ask-answer'
import type {
  PodApprovalMessage,
  PodAskMessage,
  PodItemAskMessage,
  PodPromptMessage
} from './pod-chat-model'

export type PodSettledStatus = 'answered' | 'approved' | 'declined' | 'cancelled'

export const POD_SETTLED_LABEL: Readonly<Record<PodSettledStatus, string>> = {
  answered: '回答済み',
  approved: '承認済み',
  declined: '差し戻し',
  cancelled: '取り消し'
}

/** One run of words. The bot's own (a question, a choice) are Markdown; the person's typed words
 *  and plain names are shown exactly as written. */
export type PodSettledText = { text: string; markdown: boolean }

export type PodSettledSummary = {
  status: PodSettledStatus
  /** What was asked or put up for approval, drawn on one line. */
  heading: PodSettledText
  /** The answer or decision, a line per question or per part of the decision; each line's runs are
   *  read one after another. Empty when the host's copy does not say what was chosen. */
  lines: PodSettledText[][]
}

function askLines(message: PodAskMessage | PodItemAskMessage): PodSettledText[][] {
  const lines: PodSettledText[][] = []
  for (const question of message.questions) {
    const picked = message.answered[question.id] ?? []
    const line: PodSettledText[] = question.options.flatMap((option, index) =>
      picked.includes(option.id)
        ? [{ text: `${podChoiceKey(index)} ${option.label}`, markdown: true }]
        : []
    )
    const typed = message.answeredText?.[question.id]?.trim()
    if (typed) {
      line.push({ text: typed, markdown: false })
    }
    if (line.length > 0) {
      lines.push(line)
    }
  }
  return lines
}

function approvalSummary(message: PodApprovalMessage): PodSettledSummary {
  const selected = message.options.find((option) => option.id === message.selectedOptionId)
  const status: PodSettledStatus =
    message.state === 'cancelled'
      ? 'cancelled'
      : selected?.intent === 'deny'
        ? 'declined'
        : 'approved'
  const lines: PodSettledText[][] = []
  if (status !== 'cancelled') {
    const decision = [selected?.label, message.toolName].filter(Boolean).join(' · ')
    if (decision) {
      lines.push([{ text: decision, markdown: false }])
    }
    const feedback = message.feedback?.trim()
    if (status === 'declined' && feedback) {
      lines.push([{ text: feedback, markdown: false }])
    }
  }
  return { status, heading: { text: message.title, markdown: true }, lines }
}

export function podSettledSummary(message: PodPromptMessage): PodSettledSummary {
  if (message.kind === 'approval') {
    return approvalSummary(message)
  }
  const cancelled = message.state === 'cancelled'
  return {
    status: cancelled ? 'cancelled' : 'answered',
    heading:
      message.kind === 'item-ask'
        ? { text: `#${message.itemNumber} ${message.itemTitle}`, markdown: false }
        : { text: message.questions[0]?.question ?? '', markdown: true },
    lines: cancelled ? [] : askLines(message)
  }
}
