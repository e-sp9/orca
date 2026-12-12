// A settled card (answered, approved, sent back, cancelled) folded to what matters afterwards: what
// was asked, how it ended, and the answer or decision in a line or two. The chat shows this instead
// of the whole card; the card's own body opens from it on a tap.
import { podChoiceKey } from './pod-ask-answer'
import type {
  PodApprovalMessage,
  PodAskMessage,
  PodAskQuestion,
  PodItemAskMessage,
  PodPromptMessage
} from './pod-chat-model'

export type PodSettledStatus =
  | 'answered'
  | 'approved'
  | 'declined'
  | 'cancelled'
  | 'ended-unknown'
  | 'stopped'
  | 'processed'

export const POD_SETTLED_LABEL: Readonly<Record<PodSettledStatus, string>> = {
  answered: '回答済み',
  approved: '承認済み',
  declined: '差し戻し',
  cancelled: '取り消し',
  'ended-unknown': '質問が終了しました（送信結果は不明）',
  stopped: '停止',
  processed: '処理済み'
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

export function podAnswerAttachmentName(path: string): string {
  return path.split(/[\\/]/).pop() || path
}

export function podSettledTypedAnswer(
  question: PodAskQuestion,
  typed: string | undefined
): string | undefined {
  return question.allowEmpty && typed !== undefined && !typed.trim() ? '空の回答' : typed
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
    const typed = podSettledTypedAnswer(question, message.answeredText?.[question.id])?.trim()
    if (typed) {
      line.push({ text: typed, markdown: false })
    }
    if (message.kind === 'ask') {
      for (const path of message.answeredAttachments?.[question.id] ?? []) {
        line.push({ text: `添付: ${podAnswerAttachmentName(path)}`, markdown: false })
      }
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
      : selected?.intent === 'allow'
        ? 'approved'
        : selected?.intent === 'deny'
          ? 'declined'
          : message.selectedOptionId === 'cancel' || selected?.label.trim().toLowerCase() === 'stop'
            ? 'stopped'
            : 'processed'
  const lines: PodSettledText[][] = []
  if (status !== 'cancelled') {
    const decision = [selected?.label ?? message.selectedOptionId, message.toolName]
      .filter(Boolean)
      .join(' · ')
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
  const status =
    message.state === 'cancelled' || message.state === 'ended-unknown' ? message.state : 'answered'
  return {
    status,
    heading:
      message.kind === 'item-ask'
        ? { text: `#${message.itemNumber} ${message.itemTitle}`, markdown: false }
        : { text: message.questions[0]?.question ?? '', markdown: true },
    lines: status === 'answered' ? askLines(message) : []
  }
}
