// The cards a bot asks through, inside the chat: A/B/C choices (one tap answers a single question),
// the same card for a Bot item waiting on the owner, and an approval draft with its allow /
// send-back decision.
import { useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'
import type {
  PodApprovalMessage,
  PodAskMessage,
  PodItemAskMessage,
  PodPromptMessage,
  PodPromptPick
} from '../core/pod-chat-model'
import {
  POD_APPROVAL_DECISION,
  podAskAnswersOnTap,
  podChoiceKey,
  podTapPick
} from '../core/pod-ask-answer'
import { PodHostImage, type PodImageLoader } from './PodHostImage'
import { DocIcon } from './PodIcons'
import { PodMarkdown, PodMarkdownLine } from './PodMarkdown'
import { usePodMessageStyles } from './pod-message-styles'
import { usePodTheme } from './pod-theme'

export type PodAnswerHandler = (prompt: PodPromptMessage, pick: PodPromptPick) => void

export type PodAskCardHandlers = {
  onAnswer: PodAnswerHandler
  loadImage: PodImageLoader
  onOpenImage: (uri: string, name: string) => void
}

/** A Bot item's context and the images its ask carries, above its questions. */
function ItemAskBody({
  message,
  handlers
}: {
  message: PodItemAskMessage
  handlers: PodAskCardHandlers
}) {
  const styles = usePodMessageStyles()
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

/** The card's state on its top-right: orange while it waits on the owner, quiet grey once settled. */
function StatusPill({ state, label }: { state: PodPromptMessage['state']; label?: string }) {
  const styles = usePodMessageStyles()
  const theme = usePodTheme()
  const pending = state === 'pending'
  const color = pending ? theme.accent : theme.answeredText
  const text = pending
    ? (label ?? '要確認')
    : state === 'answered'
      ? (label ?? '回答済み')
      : '取り消し'
  return (
    <View
      style={[styles.statusPill, pending ? styles.statusPending : styles.statusDone]}
      accessibilityLabel={text}
    >
      <View style={[styles.statusDot, { backgroundColor: color }]} />
      <Text numberOfLines={1} style={[styles.statusText, { color }]}>
        {text}
      </Text>
    </View>
  )
}

export function PodAskCard({
  message,
  handlers
}: {
  message: PodAskMessage | PodItemAskMessage
  handlers: PodAskCardHandlers
}) {
  const { onAnswer } = handlers
  const styles = usePodMessageStyles()
  const [picks, setPicks] = useState<Record<string, string[]>>({})
  const [freeText, setFreeText] = useState<Record<string, string>>({})
  const pending = message.state === 'pending'
  const oneTap = podAskAnswersOnTap(message)

  const toggle = (questionId: string, optionId: string, multi: boolean) => {
    if (!pending) {
      return
    }
    if (oneTap) {
      onAnswer(message, podTapPick(message, optionId))
      return
    }
    setPicks((previous) => {
      const current = previous[questionId] ?? []
      const next = multi
        ? current.includes(optionId)
          ? current.filter((id) => id !== optionId)
          : [...current, optionId]
        : [optionId]
      return { ...previous, [questionId]: next }
    })
  }

  return (
    <View style={styles.card} testID={`pod-ask-${message.id}`}>
      <View style={styles.cardHead}>
        {message.kind === 'item-ask' ? (
          <Text numberOfLines={1} style={styles.cardHeadTitle}>
            #{message.itemNumber} {message.itemTitle}
          </Text>
        ) : null}
        <StatusPill state={message.state} />
      </View>
      {message.kind === 'item-ask' ? <ItemAskBody message={message} handlers={handlers} /> : null}
      {message.questions.map((question, questionIndex) => {
        const chosen = pending ? (picks[question.id] ?? []) : (message.answered[question.id] ?? [])
        return (
          <View
            key={question.id}
            style={[styles.question, questionIndex > 0 && styles.questionGap]}
          >
            {question.header ? (
              <PodMarkdownLine text={question.header} style={styles.cardHeader} />
            ) : null}
            <PodMarkdownLine text={question.question} style={styles.cardQuestion} />
            <View style={styles.choices}>
              {question.options.map((option, index) => {
                const picked = chosen.includes(option.id)
                const dimmed = !pending && !picked
                return (
                  <Pressable
                    key={option.id}
                    testID={`pod-choice-${message.id}-${podChoiceKey(index)}`}
                    accessibilityRole={question.multiSelect ? 'checkbox' : 'radio'}
                    accessibilityState={{ checked: picked, disabled: !pending }}
                    disabled={!pending}
                    onPress={() => toggle(question.id, option.id, question.multiSelect)}
                    style={({ pressed }) => [
                      styles.choice,
                      pressed && styles.choicePressed,
                      picked && styles.choicePicked,
                      dimmed && styles.choiceDimmed
                    ]}
                  >
                    <View style={[styles.choiceKey, picked && styles.choiceKeyPicked]}>
                      <Text style={[styles.choiceKeyText, picked && styles.choiceKeyTextPicked]}>
                        {podChoiceKey(index)}
                      </Text>
                    </View>
                    <View style={styles.choiceBody}>
                      <View style={styles.choiceLine}>
                        <PodMarkdownLine
                          text={option.label}
                          style={[styles.choiceLabel, picked && styles.choiceLabelPicked]}
                        />
                        {option.recommended ? (
                          <View style={styles.recommended}>
                            <Text style={styles.recommendedText}>推奨</Text>
                          </View>
                        ) : null}
                      </View>
                      {option.description ? (
                        <PodMarkdownLine text={option.description} style={styles.choiceDesc} />
                      ) : null}
                    </View>
                  </Pressable>
                )
              })}
            </View>
            {pending && question.allowsFreeText ? (
              <TextInput
                value={freeText[question.id] ?? ''}
                onChangeText={(text) =>
                  setFreeText((previous) => ({ ...previous, [question.id]: text }))
                }
                placeholder="その他（自由に回答）"
                placeholderTextColor={styles.placeholder.color}
                style={styles.freeText}
              />
            ) : null}
          </View>
        )
      })}
      {pending && (!oneTap || message.questions.some((question) => question.allowsFreeText)) ? (
        <Pressable
          testID={`pod-ask-submit-${message.id}`}
          accessibilityRole="button"
          onPress={() => onAnswer(message, { optionIds: picks, freeText })}
          style={styles.primaryPill}
        >
          <Text style={styles.primaryPillText}>回答を送信</Text>
        </Pressable>
      ) : null}
    </View>
  )
}

export function PodApprovalCard({
  message,
  onAnswer
}: {
  message: PodApprovalMessage
  onAnswer: PodAnswerHandler
}) {
  const styles = usePodMessageStyles()
  const theme = usePodTheme()
  const [declining, setDeclining] = useState(false)
  const [feedback, setFeedback] = useState('')
  const pending = message.state === 'pending'
  const allow = message.options.find((option) => option.intent === 'allow')
  const deny = message.options.find((option) => option.intent === 'deny')
  const others = message.options.filter((option) => option !== allow && option !== deny)
  const selected = message.options.find((option) => option.id === message.selectedOptionId)
  const decide = (optionId: string, words?: string) =>
    onAnswer(message, {
      optionIds: { [POD_APPROVAL_DECISION]: [optionId] },
      ...(words ? { feedback: words } : {})
    })

  return (
    <View style={styles.card} testID={`pod-approval-${message.id}`}>
      <View style={styles.cardHead}>
        <View style={styles.draftKind}>
          <DocIcon color={theme.ink2} size={15} />
          <Text style={styles.draftKindText}>承認ドラフト</Text>
          {message.toolName ? (
            <Text numberOfLines={1} style={styles.draftTool}>
              {message.toolName}
            </Text>
          ) : null}
        </View>
        <StatusPill
          state={message.state}
          label={pending ? '承認待ち' : selected?.intent === 'deny' ? '差し戻し済み' : '承認済み'}
        />
      </View>
      <PodMarkdownLine text={message.title} style={styles.draftTitle} />
      {message.description ? (
        <View style={[styles.draftProse, message.detail ? styles.draftDescription : null]}>
          <PodMarkdown text={message.description} tone="card" interactive={false} />
        </View>
      ) : null}
      {message.detail && message.detailProse ? (
        // A plan is drawn from its Markdown.
        <View style={styles.draftProse}>
          <PodMarkdown text={message.detail} tone="card" interactive={false} />
        </View>
      ) : message.detail ? (
        // A command or a tool's input: exactly as the tool will run it.
        <Text selectable style={styles.draftBody}>
          {message.detail}
        </Text>
      ) : null}
      {pending && declining ? (
        <View style={styles.declineBox}>
          <TextInput
            autoFocus
            value={feedback}
            onChangeText={setFeedback}
            placeholder="差し戻す理由（Bot に伝わります）"
            placeholderTextColor={theme.ink3}
            style={styles.freeText}
          />
          <View style={styles.actionsRow}>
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
              onPress={() => deny && decide(deny.id, feedback)}
              style={styles.primaryPill}
            >
              <Text style={styles.primaryPillText}>差し戻す</Text>
            </Pressable>
          </View>
        </View>
      ) : null}
      {pending && !declining ? (
        <View style={styles.actionsRow}>
          {others.map((option) => (
            <Pressable
              key={option.id}
              accessibilityRole="button"
              onPress={() => decide(option.id)}
              style={styles.secondaryPill}
            >
              <Text style={styles.secondaryPillText}>{option.label}</Text>
            </Pressable>
          ))}
          {deny ? (
            <Pressable
              testID={`pod-approval-deny-${message.id}`}
              accessibilityRole="button"
              onPress={() => (message.declineTakesFeedback ? setDeclining(true) : decide(deny.id))}
              style={styles.textButton}
            >
              <Text style={styles.textButtonText}>{deny.label}</Text>
            </Pressable>
          ) : null}
          {allow ? (
            <Pressable
              testID={`pod-approval-allow-${message.id}`}
              accessibilityRole="button"
              onPress={() => decide(allow.id)}
              style={styles.primaryPill}
            >
              <Text style={styles.primaryPillText}>{allow.label}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  )
}
