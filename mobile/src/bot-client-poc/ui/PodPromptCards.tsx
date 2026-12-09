// The cards a bot asks through, inside the chat: A/B/C choices (one tap answers a single question),
// the same card for a Bot item waiting on the owner, and an approval with its allow / send-back
// decision. A waiting card is trimmed to its question and its choices: the field for typed words
// and the send button appear only once they are needed. A settled card folds to a summary
// (PodSettledCard).
import { useState } from 'react'
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import type {
  PodApprovalMessage,
  PodAskMessage,
  PodAskQuestion,
  PodItemAskMessage,
  PodPromptMessage,
  PodPromptPick
} from '../core/pod-chat-model'
import { POD_APPROVAL_DECISION, podAskAnswersOnTap, podTapPick } from '../core/pod-ask-answer'
import { PodAskQuestions } from './PodAskQuestions'
import { PodHostImage, type PodImageLoader } from './PodHostImage'
import { DocIcon, TerminalIcon } from './PodIcons'
import { PodMarkdown, PodMarkdownLine } from './PodMarkdown'
import { PodSettledCard } from './PodSettledCard'
import { usePodCardStyles } from './pod-card-styles'
import { POD_MIN_TAP_TARGET, usePodTheme } from './pod-theme'

export type PodAnswerHandler = (prompt: PodPromptMessage, pick: PodPromptPick) => void

export type PodAskCardHandlers = {
  onAnswer: PodAnswerHandler
  loadImage: PodImageLoader
  onOpenImage: (uri: string, name: string) => void
}

/** A compact button is 36 tall; this much slop above and below makes its target a full thumb. */
const COMPACT_SLOP = { top: (POD_MIN_TAP_TARGET - 36) / 2, bottom: (POD_MIN_TAP_TARGET - 36) / 2 }

/** A Bot item's context and the images its ask carries, above its questions. */
function ItemAskBody({
  message,
  handlers
}: {
  message: PodItemAskMessage
  handlers: PodAskCardHandlers
}) {
  const styles = usePodCardStyles()
  return (
    <>
      {message.context ? (
        <View style={styles.itemContext}>
          <PodMarkdown text={message.context} tone="card" />
        </View>
      ) : null}
      {message.images.length > 0 ? (
        <View style={styles.itemImages}>
          {message.images.map((image) => (
            <PodHostImage
              key={image.path}
              testID={`pod-item-image-${message.itemUid}`}
              path={image.path}
              previewUri={null}
              loadImage={handlers.loadImage}
              onOpen={handlers.onOpenImage}
              width={168}
              height={104}
            />
          ))}
        </View>
      ) : null}
    </>
  )
}

/** What is chosen so far, said beside the send button. */
function askHint(
  message: PodAskMessage | PodItemAskMessage,
  picks: Readonly<Record<string, readonly string[]>>,
  freeText: Readonly<Record<string, string>>
): string {
  const answered = message.questions.filter(
    (question) =>
      (picks[question.id]?.length ?? 0) > 0 ||
      (question.allowsFreeText && (freeText[question.id] ?? '').trim().length > 0)
  ).length
  if (message.questions.length > 1) {
    return `${answered} / ${message.questions.length} 問に回答`
  }
  const only = message.questions[0]
  const count = only ? (picks[only.id]?.length ?? 0) : 0
  return only?.multiSelect && count > 0 ? `${count} 件を選択中` : ''
}

export function PodAskCard({
  message,
  handlers
}: {
  message: PodAskMessage | PodItemAskMessage
  handlers: PodAskCardHandlers
}) {
  const { onAnswer } = handlers
  const styles = usePodCardStyles()
  const [picks, setPicks] = useState<Record<string, string[]>>({})
  const [freeText, setFreeText] = useState<Record<string, string>>({})
  const oneTap = podAskAnswersOnTap(message)
  const testID = `pod-ask-${message.id}`

  if (message.state !== 'pending') {
    return (
      <PodSettledCard message={message} testID={testID}>
        <View style={styles.settledBody}>
          {message.kind === 'item-ask' ? (
            <ItemAskBody message={message} handlers={handlers} />
          ) : null}
          <PodAskQuestions message={message} draft={null} />
        </View>
      </PodSettledCard>
    )
  }

  const onPick = (question: PodAskQuestion, optionId: string) => {
    if (oneTap) {
      onAnswer(message, podTapPick(message, optionId))
      return
    }
    setPicks((previous) => {
      const current = previous[question.id] ?? []
      const next = question.multiSelect
        ? current.includes(optionId)
          ? current.filter((id) => id !== optionId)
          : [...current, optionId]
        : [optionId]
      return { ...previous, [question.id]: next }
    })
  }
  const onType = (questionId: string, text: string) =>
    setFreeText((previous) => ({ ...previous, [questionId]: text }))
  const typed = message.questions.some(
    (question) => question.allowsFreeText && (freeText[question.id] ?? '').trim().length > 0
  )
  const picked = Object.values(picks).some((ids) => ids.length > 0)

  return (
    <View style={styles.card} testID={testID}>
      <View style={styles.askBody}>
        {message.kind === 'item-ask' ? (
          <>
            <Text numberOfLines={1} style={styles.cardContext}>
              #{message.itemNumber} {message.itemTitle}
            </Text>
            <ItemAskBody message={message} handlers={handlers} />
          </>
        ) : null}
        <PodAskQuestions message={message} draft={{ picks, freeText, onPick, onType }} />
        {picked || typed ? (
          <View style={styles.askFooter}>
            <Text numberOfLines={1} style={styles.askHint}>
              {askHint(message, picks, freeText)}
            </Text>
            <Pressable
              testID={`pod-ask-submit-${message.id}`}
              accessibilityRole="button"
              accessibilityLabel="回答を送信"
              hitSlop={COMPACT_SLOP}
              onPress={() => onAnswer(message, { optionIds: picks, freeText })}
              style={styles.compactPill}
            >
              <Text style={styles.compactPillText}>送信</Text>
            </Pressable>
          </View>
        ) : null}
      </View>
    </View>
  )
}

/** What an approval puts up: its words, then the plan (Markdown) or the command (as written). */
function ApprovalDetail({ message, titled }: { message: PodApprovalMessage; titled: boolean }) {
  const styles = usePodCardStyles()
  const words = titled || message.description
  return (
    <>
      {words ? (
        <View style={styles.approvalSection}>
          {titled ? <PodMarkdownLine text={message.title} style={styles.approvalTitle} /> : null}
          {message.description ? (
            <View style={titled ? styles.approvalDescription : null}>
              <PodMarkdown text={message.description} tone="card" interactive={false} />
            </View>
          ) : null}
        </View>
      ) : null}
      {words && message.detail ? <View style={styles.divider} /> : null}
      {message.detail && message.detailProse ? (
        // A plan is drawn from its Markdown.
        <View style={styles.approvalSection}>
          <PodMarkdown text={message.detail} tone="card" interactive={false} />
        </View>
      ) : message.detail ? (
        // A command or a tool's input: exactly as the tool will run it, scrolling sideways.
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.approvalCode}
        >
          <Text selectable style={styles.approvalCodeText}>
            {message.detail}
          </Text>
        </ScrollView>
      ) : null}
    </>
  )
}

export function PodApprovalCard({
  message,
  onAnswer
}: {
  message: PodApprovalMessage
  onAnswer: PodAnswerHandler
}) {
  const styles = usePodCardStyles()
  const theme = usePodTheme()
  const [declining, setDeclining] = useState(false)
  const [feedback, setFeedback] = useState('')
  const testID = `pod-approval-${message.id}`

  if (message.state !== 'pending') {
    return (
      <PodSettledCard message={message} testID={testID}>
        {message.description || message.detail ? (
          <ApprovalDetail message={message} titled={false} />
        ) : null}
      </PodSettledCard>
    )
  }

  const allow = message.options.find((option) => option.intent === 'allow')
  const deny = message.options.find((option) => option.intent === 'deny')
  const others = message.options.filter((option) => option !== allow && option !== deny)
  const decide = (optionId: string, words?: string) =>
    onAnswer(message, {
      optionIds: { [POD_APPROVAL_DECISION]: [optionId] },
      ...(words ? { feedback: words } : {})
    })

  return (
    <View style={styles.card} testID={testID}>
      <View style={styles.approvalHead}>
        {message.detailProse ? (
          <DocIcon color={theme.ink2} size={16} />
        ) : (
          <TerminalIcon color={theme.ink2} size={16} />
        )}
        <Text numberOfLines={1} style={styles.approvalKind}>
          {message.detailProse ? '計画の確認' : '実行の承認'}
        </Text>
        {message.toolName ? (
          <Text numberOfLines={1} style={styles.approvalTool}>
            {message.toolName}
          </Text>
        ) : (
          <View style={styles.approvalSpacer} />
        )}
        <View style={styles.approvalState} accessibilityLabel="承認待ち">
          <View style={styles.approvalStateDot} />
          <Text style={styles.approvalStateText}>承認待ち</Text>
        </View>
      </View>
      <View style={styles.divider} />
      <ApprovalDetail message={message} titled />
      {declining ? (
        <>
          <View style={styles.divider} />
          <TextInput
            autoFocus
            value={feedback}
            onChangeText={setFeedback}
            placeholder="差し戻す理由（Bot に伝わります）"
            placeholderTextColor={theme.ink3}
            style={styles.declineField}
          />
          <View style={styles.approvalFooter}>
            <Pressable
              accessibilityRole="button"
              onPress={() => setDeclining(false)}
              style={styles.textButton}
            >
              <Text style={styles.textButtonText}>やめる</Text>
            </Pressable>
            <Pressable
              testID={`pod-approval-decline-send-${message.id}`}
              accessibilityRole="button"
              hitSlop={COMPACT_SLOP}
              onPress={() => deny && decide(deny.id, feedback)}
              style={styles.compactPill}
            >
              <Text style={styles.compactPillText}>差し戻す</Text>
            </Pressable>
          </View>
        </>
      ) : (
        <>
          <View style={styles.divider} />
          <View style={styles.approvalFooter}>
            {deny ? (
              <Pressable
                testID={`pod-approval-deny-${message.id}`}
                accessibilityRole="button"
                onPress={() =>
                  message.declineTakesFeedback ? setDeclining(true) : decide(deny.id)
                }
                style={styles.textButton}
              >
                <Text style={styles.textButtonText}>{deny.label}</Text>
              </Pressable>
            ) : (
              <View />
            )}
            <View style={styles.approvalFooterEnd}>
              {others.map((option) => (
                <Pressable
                  key={option.id}
                  accessibilityRole="button"
                  onPress={() => decide(option.id)}
                  style={styles.textButton}
                >
                  <Text numberOfLines={1} style={styles.textButtonText}>
                    {option.label}
                  </Text>
                </Pressable>
              ))}
              {allow ? (
                <Pressable
                  testID={`pod-approval-allow-${message.id}`}
                  accessibilityRole="button"
                  hitSlop={COMPACT_SLOP}
                  onPress={() => decide(allow.id)}
                  style={styles.compactPill}
                >
                  <Text style={styles.compactPillText}>{allow.label}</Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        </>
      )}
    </View>
  )
}
