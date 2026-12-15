import { chatJa } from '../locales/pod-chat-ja'
import { PodMediaCards } from './PodMediaCards'
// The cards a bot asks through, inside the chat: A/B/C choices (one tap answers a single question),
// the same card for a Bot item waiting on the owner, and an approval with its allow / send-back
// decision. A waiting card is trimmed to its question and its choices: the field for typed words
// and the send button appear only once they are needed. A settled card folds to a summary
// (PodSettledCard).
import { useState, type ReactNode } from 'react'
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import type {
  PodApprovalMessage,
  PodAskMessage,
  PodItemAskMessage,
  PodPromptMessage,
  PodPromptPick
} from '../core/pod-chat-model'
import type { PodLocalAnswers } from '../core/pod-answer-state'
import {
  POD_APPROVAL_DECISION,
  podAnswerRequest,
  podAskTypedAnswer,
  podAskAnswersOnTap,
  podEditAskDraft,
  podTapPick,
  podUnansweredRequired
} from '../core/pod-ask-answer'
import { PodAskQuestions } from './PodAskQuestions'
import { PodHostImage, type PodImageLoader, type PodOpenImage } from './PodHostImage'
import { DocIcon, TerminalIcon } from './PodIcons'
import { PodMarkdown, PodMarkdownLine } from './PodMarkdown'
import { PodSettledCard } from './PodSettledCard'
import { usePodCardStyles } from './pod-card-styles'
import { usePodTheme } from './pod-theme'

export type PodAnswerHandler = (prompt: PodPromptMessage, pick: PodPromptPick) => void

export type PodPromptControls = {
  onAnswer: PodAnswerHandler
  showContextInitially?: boolean
  answers?: PodLocalAnswers
  onToggleDetail?: () => void
}

export type PodAskCardHandlers = PodPromptControls & {
  loadImage: PodImageLoader
  onOpenImage: PodOpenImage
}

function PromptAction({
  children,
  primary,
  disabled,
  testID,
  onPress
}: {
  children: ReactNode
  primary?: boolean
  disabled?: boolean
  testID?: string
  onPress: () => void
}) {
  const styles = usePodCardStyles()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      testID={testID}
      onPress={onPress}
      style={[styles.actionTarget, !primary && styles.textButton]}
    >
      {primary ? (
        <View style={[styles.compactPill, disabled && styles.pillDisabled]}>
          <Text style={styles.compactPillText}>{children}</Text>
        </View>
      ) : (
        <Text style={styles.textButtonText}>{children}</Text>
      )}
    </Pressable>
  )
}

function promptNotice(controls: PodPromptControls, id: string) {
  const local = controls.answers?.get(id)
  return {
    locked: local?.phase === 'submitting' || local?.phase === 'unknown',
    message:
      local?.phase === 'submitting'
        ? '送信中'
        : local?.phase === 'unknown'
          ? chatJa.deliveryUnknown
          : local?.error
  }
}

/** A Bot item's context and the images its ask carries, above its questions. */
function ItemAskBody({ message, handlers }: AskProps & { message: PodItemAskMessage }) {
  const styles = usePodCardStyles()
  return (
    <>
      {message.context ? (
        <View style={styles.itemContext}>
          <PodMarkdown text={message.context} tone="card" />
        </View>
      ) : null}
      {message.visuals?.length ? <PodMediaCards items={[]} visuals={message.visuals} /> : null}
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
      podAskTypedAnswer(question, freeText[question.id]) !== undefined
  ).length
  if (message.questions.length > 1) {
    return `${answered} / ${message.questions.length} 問に回答`
  }
  const only = message.questions[0]
  const count = only ? (picks[only.id]?.length ?? 0) : 0
  return only?.multiSelect && count > 0 ? `${count} 件を選択中` : ''
}

type AskProps = { message: PodAskMessage | PodItemAskMessage; handlers: PodAskCardHandlers }
export function PodAskCard({ message, handlers }: AskProps) {
  const { onAnswer } = handlers
  const styles = usePodCardStyles()
  const [showContext, setShowContext] = useState(
    handlers.showContextInitially ||
      (message.kind === 'item-ask' && !message.questions[0]?.question)
  )
  const draft = handlers.answers?.get(message.id)?.draft
  const [pick, setPick] = useState<PodPromptPick>(draft ?? { optionIds: {} })
  const { optionIds: picks, freeText = {} } = pick
  const notice = promptNotice(handlers, message.id)
  const oneTap = podAskAnswersOnTap(message)
  const testID = `pod-ask-${message.id}`

  if (message.state !== 'pending') {
    return (
      <PodSettledCard message={message} testID={testID} onToggle={handlers.onToggleDetail}>
        <View style={styles.settledBody}>
          {message.kind === 'item-ask' ? (
            <ItemAskBody message={message} handlers={handlers} />
          ) : null}
          <PodAskQuestions message={message} draft={null} />
        </View>
      </PodSettledCard>
    )
  }

  const typed = message.questions.some(
    (question) => podAskTypedAnswer(question, freeText[question.id]) !== undefined
  )
  const picked = Object.values(picks).some((ids) => ids.length > 0)
  const missing = podUnansweredRequired(message, pick)
  const canSend = podAnswerRequest(message, pick).ok

  return (
    <View style={styles.card} testID={testID}>
      <View style={styles.askBody}>
        {message.kind === 'item-ask' ? (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text numberOfLines={1} style={[styles.cardContext, { flex: 1 }]}>
                #{message.itemNumber} {message.itemTitle}
              </Text>
              {message.context || message.images.length || message.visuals?.length ? (
                <Pressable
                  testID="pod-ask-context"
                  accessibilityRole="button"
                  accessibilityState={{ expanded: showContext }}
                  onPress={() => setShowContext((open) => !open)}
                  style={styles.actionTarget}
                >
                  <Text style={styles.contextButton}>
                    {showContext ? chatJa.hideContext : chatJa.showContext}
                  </Text>
                </Pressable>
              ) : null}
            </View>
            {showContext ? <ItemAskBody message={message} handlers={handlers} /> : null}
          </>
        ) : null}
        <PodAskQuestions
          message={message}
          draft={{
            picks,
            freeText,
            disabled: notice.locked,
            onPick: (question, optionId) => {
              if (oneTap && !(message.kind === 'item-ask' && (typed || picked))) {
                const answer = podTapPick(message, optionId)
                setPick(answer)
                onAnswer(message, answer)
              } else {
                setPick((draft) => podEditAskDraft(message, draft, question, { optionId }))
              }
            },
            onType: (question, text) =>
              setPick((draft) => podEditAskDraft(message, draft, question, { text }))
          }}
        />
        {notice.message ? (
          <Text accessibilityLiveRegion="polite" style={styles.promptNotice}>
            {notice.message}
          </Text>
        ) : null}
        {!oneTap || picked || typed ? (
          <View style={styles.askFooter}>
            <Text style={styles.askHint}>
              {missing ? chatJa.unanswered(missing) : askHint(message, picks, freeText)}
            </Text>
            <PromptAction
              testID={`pod-ask-submit-${message.id}`}
              primary
              disabled={!canSend || notice.locked}
              onPress={() => onAnswer(message, pick)}
            >
              {chatJa.send}
            </PromptAction>
          </View>
        ) : null}
      </View>
    </View>
  )
}

/** What an approval puts up: its words, then the plan (Markdown) or the command (as written). */
function ApprovalDetail({ message }: { message: PodApprovalMessage }) {
  const styles = usePodCardStyles()
  const words = message.title || message.description || message.feedback
  return (
    <>
      {words ? (
        <View style={styles.approvalSection}>
          <PodMarkdownLine text={message.title} style={styles.approvalTitle} />
          {message.feedback ? (
            <Text selectable style={[styles.choiceLabel, styles.approvalDescription]}>
              {message.feedback}
            </Text>
          ) : null}
          {message.description ? (
            <View style={styles.approvalDescription}>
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
  ...controls
}: { message: PodApprovalMessage } & PodPromptControls) {
  const styles = usePodCardStyles()
  const theme = usePodTheme()
  const draft = controls.answers?.get(message.id)?.draft
  const [declining, setDeclining] = useState(draft?.feedback !== undefined)
  const [feedback, setFeedback] = useState(draft?.feedback ?? '')
  const testID = `pod-approval-${message.id}`
  const notice = promptNotice(controls, message.id)

  if (message.state !== 'pending') {
    return (
      <PodSettledCard message={message} testID={testID} onToggle={controls.onToggleDetail}>
        <ApprovalDetail message={message} />
      </PodSettledCard>
    )
  }

  const allow =
    message.options.find((option) => option.recommended && option.intent === 'allow') ??
    message.options.find((option) => option.intent === 'allow')
  const deny = message.options.find((option) => option.intent === 'deny')
  const others = message.options.filter((option) => option !== allow && option !== deny)
  const decide = (optionId: string, words?: string) =>
    controls.onAnswer(message, {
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
          {message.detailProse ? chatJa.confirmPlan : chatJa.confirmAction}
        </Text>
        {message.toolName ? (
          <Text numberOfLines={1} style={styles.approvalTool}>
            {message.toolName}
          </Text>
        ) : (
          <View style={styles.approvalSpacer} />
        )}
      </View>
      <View style={styles.divider} />
      <ApprovalDetail message={message} />
      {notice.message ? (
        <Text
          accessibilityLiveRegion="polite"
          style={[styles.approvalSection, styles.promptNotice]}
        >
          {notice.message}
        </Text>
      ) : null}
      {declining ? (
        <>
          <View style={styles.divider} />
          <TextInput
            autoFocus
            editable={!notice.locked}
            value={feedback}
            onChangeText={setFeedback}
            placeholder={chatJa.reason}
            placeholderTextColor={theme.ink3}
            style={styles.declineField}
          />
          <View style={styles.approvalFooter}>
            <PromptAction disabled={notice.locked} onPress={() => setDeclining(false)}>
              {chatJa.cancel}
            </PromptAction>
            <PromptAction
              testID={`pod-approval-decline-send-${message.id}`}
              primary
              disabled={notice.locked}
              onPress={() => deny && decide(deny.id, feedback)}
            >
              {chatJa.sendBack}
            </PromptAction>
          </View>
        </>
      ) : (
        <>
          <View style={styles.divider} />
          <View style={styles.approvalFooter}>
            {deny ? (
              <PromptAction
                testID={`pod-approval-deny-${message.id}`}
                disabled={notice.locked}
                onPress={() =>
                  message.declineTakesFeedback ? setDeclining(true) : decide(deny.id)
                }
              >
                {deny.label}
              </PromptAction>
            ) : null}
            {others.map((option) => (
              <PromptAction
                key={option.id}
                disabled={notice.locked}
                onPress={() => decide(option.id)}
              >
                {option.label}
              </PromptAction>
            ))}
            {allow ? (
              <PromptAction
                testID={`pod-approval-allow-${message.id}`}
                primary
                disabled={notice.locked}
                onPress={() => decide(allow.id)}
              >
                {allow.label}
              </PromptAction>
            ) : null}
          </View>
        </>
      )}
    </View>
  )
}
