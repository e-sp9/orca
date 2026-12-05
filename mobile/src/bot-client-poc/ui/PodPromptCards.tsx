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
import { usePodMessageStyles } from './pod-message-styles'
import { usePodTheme } from './pod-theme'

export type PodAnswerHandler = (prompt: PodPromptMessage, pick: PodPromptPick) => void

export type PodAskCardHandlers = {
  onAnswer: PodAnswerHandler
  loadImage: PodImageLoader
  onOpenImage: (uri: string, name: string) => void
}

/** A Bot item's line above its questions: which item, its context, and the images its ask carries. */
function ItemAskHead({
  message,
  handlers
}: {
  message: PodItemAskMessage
  handlers: PodAskCardHandlers
}) {
  const styles = usePodMessageStyles()
  return (
    <View style={styles.itemHead}>
      <Text numberOfLines={1} style={styles.itemTitle}>
        Bot item #{message.itemNumber} · {message.itemTitle}
      </Text>
      {message.context ? <Text style={styles.itemContext}>{message.context}</Text> : null}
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
              width={150}
              height={90}
            />
          ))}
        </View>
      ) : null}
    </View>
  )
}

function CardTag({ state, label }: { state: PodPromptMessage['state']; label?: string }) {
  const styles = usePodMessageStyles()
  if (state === 'pending') {
    return (
      <View style={styles.tagRow}>
        <View style={styles.tagDot} />
        <Text style={styles.tagPending}>{label ?? '要確認'}</Text>
      </View>
    )
  }
  return (
    <View style={styles.tagAnswered}>
      <Text style={styles.tagAnsweredText}>
        {state === 'answered' ? (label ?? '回答済み') : '取り消し'}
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
      <View style={styles.cardMeta}>
        <CardTag state={message.state} />
        {message.kind === 'item-ask' ? (
          <Text style={styles.cardRef}>#{message.itemNumber}</Text>
        ) : null}
      </View>
      {message.kind === 'item-ask' ? <ItemAskHead message={message} handlers={handlers} /> : null}
      {message.questions.map((question) => {
        const chosen = pending ? (picks[question.id] ?? []) : (message.answered[question.id] ?? [])
        return (
          <View key={question.id} style={styles.question}>
            {question.header ? <Text style={styles.cardHeader}>{question.header}</Text> : null}
            <Text style={styles.cardQuestion}>{question.question}</Text>
            <View style={styles.choices}>
              {question.options.map((option, index) => {
                const picked = chosen.includes(option.id)
                const dimmed = !pending && !picked
                return (
                  <Pressable
                    key={option.id}
                    testID={`pod-choice-${message.id}-${podChoiceKey(index)}`}
                    disabled={!pending}
                    onPress={() => toggle(question.id, option.id, question.multiSelect)}
                    style={[
                      styles.choice,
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
                      <Text style={[styles.choiceLabel, picked && styles.choiceLabelPicked]}>
                        {option.label}
                        {option.recommended ? <Text style={styles.recommended}> 推奨</Text> : null}
                      </Text>
                      {option.description ? (
                        <Text style={styles.choiceDesc}>{option.description}</Text>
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
      <View style={styles.cardMeta}>
        <CardTag
          state={message.state}
          label={pending ? '承認待ち' : selected?.intent === 'deny' ? '差し戻し済み' : '承認済み'}
        />
        {message.toolName ? <Text style={styles.cardRef}>{message.toolName}</Text> : null}
      </View>
      <View style={styles.draftHead}>
        <DocIcon color={theme.ink2} size={15} />
        <Text style={styles.draftHeadText}>承認ドラフト</Text>
      </View>
      <Text style={styles.draftTitle}>{message.title}</Text>
      {message.detail ? (
        <Text numberOfLines={8} style={styles.draftBody}>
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
            <Pressable onPress={() => setDeclining(false)} style={styles.secondaryPill}>
              <Text style={styles.secondaryPillText}>やめる</Text>
            </Pressable>
            <Pressable
              testID={`pod-approval-decline-send-${message.id}`}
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
              onPress={() => decide(option.id)}
              style={styles.secondaryPill}
            >
              <Text style={styles.secondaryPillText}>{option.label}</Text>
            </Pressable>
          ))}
          {deny ? (
            <Pressable
              testID={`pod-approval-deny-${message.id}`}
              onPress={() => (message.declineTakesFeedback ? setDeclining(true) : decide(deny.id))}
              style={styles.secondaryPill}
            >
              <Text style={styles.secondaryPillText}>{deny.label}</Text>
            </Pressable>
          ) : null}
          {allow ? (
            <Pressable
              testID={`pod-approval-allow-${message.id}`}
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
