// The questions of an A/B/C card: each question in bold, its choices as rows behind a small key,
// and, where the bot also takes typed words, one quiet last row that opens a field only when it is
// tapped. A waiting card takes taps; a settled one shows the same rows with what was chosen marked.
import { chatJa } from '../locales/pod-chat-ja'
import { useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'
import type { PodAskMessage, PodAskQuestion, PodItemAskMessage } from '../core/pod-chat-model'
import { podAnswerAttachmentName, podSettledTypedAnswer } from '../core/pod-prompt-summary'
import { podChoiceKey } from '../core/pod-ask-answer'
import { PencilIcon } from './PodIcons'
import { podParseMarkdown } from '../core/pod-markdown'
import { podBlockMedia, podMediaTarget } from '../core/pod-media'
import { PodMediaCards } from './PodMediaCards'
import { PodMarkdownLine } from './PodMarkdown'
import { usePodCardStyles } from './pod-card-styles'
import { usePodTheme } from './pod-theme'

/** What is picked and typed on a waiting card, and how a tap or a keystroke changes it. */
export type PodAskDraft = {
  picks: Readonly<Record<string, readonly string[]>>
  freeText: Readonly<Record<string, string>>
  onPick: (question: PodAskQuestion, optionId: string) => void
  onType: (question: PodAskQuestion, text: string) => void
  disabled: boolean
}

/** A choice's test id. The first question keeps the short form a single-question card always had. */
function choiceTestId(messageId: string, questionId: string, questionIndex: number, index: number) {
  const key = podChoiceKey(index)
  return questionIndex === 0
    ? `pod-choice-${messageId}-${key}`
    : `pod-choice-${messageId}-${questionId}-${key}`
}

/** The row for typed words: a quiet label until tapped, then its field. */
function OtherRow({
  messageId,
  question,
  draft
}: {
  messageId: string
  question: PodAskQuestion
  draft: PodAskDraft
}) {
  const styles = usePodCardStyles()
  const theme = usePodTheme()
  const [open, setOpen] = useState(false)
  const text = draft.freeText[question.id] ?? ''
  // A question with no choices is its field; typed words keep the field in view.
  const field = open || text.length > 0 || question.options.length === 0
  const key = (
    <View style={styles.choiceKey}>
      <PencilIcon color={theme.ink3} size={11} />
    </View>
  )
  if (!field) {
    return (
      <Pressable
        testID={`pod-ask-other-${messageId}-${question.id}`}
        accessibilityRole="button"
        accessibilityLabel={chatJa.enterOther}
        disabled={draft.disabled}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [styles.choice, pressed && styles.choicePressed]}
      >
        {key}
        <Text style={styles.otherLabel}>{chatJa.otherPlaceholder}</Text>
      </Pressable>
    )
  }
  return (
    <View style={[styles.choice, styles.otherOpen]}>
      {key}
      <TextInput
        testID={`pod-ask-other-input-${messageId}-${question.id}`}
        accessibilityLabel={chatJa.otherAnswer}
        autoFocus={open}
        value={text}
        editable={!draft.disabled}
        onChangeText={(next) => draft.onType(question, next)}
        onBlur={() => setOpen(false)}
        placeholder={chatJa.otherPlaceholder}
        placeholderTextColor={styles.placeholder.color}
        style={styles.otherField}
      />
    </View>
  )
}

export function PodAskQuestions({
  message,
  draft
}: {
  message: PodAskMessage | PodItemAskMessage
  /** Null once the card is settled: the rows show what was chosen and take no taps. */
  draft: PodAskDraft | null
}) {
  const styles = usePodCardStyles()
  const theme = usePodTheme()
  return (
    <>
      {message.questions.map((question, questionIndex) => {
        const references = [
          question.header,
          question.question,
          ...question.options.flatMap((option) => [option.label, option.description])
        ]
          .filter(Boolean)
          .join('\n')
        const media = /[/\\]/.test(references)
          ? podParseMarkdown(references).flatMap(podBlockMedia)
          : []
        const paired =
          question.options.length === 2 &&
          question.options.every(
            (option) => option.label.length <= 10 && !option.description && !option.recommended
          )
        const chosen = draft
          ? (draft.picks[question.id] ?? [])
          : (message.answered[question.id] ?? [])
        const typed = draft
          ? null
          : podSettledTypedAnswer(question, message.answeredText?.[question.id])
        return (
          <View key={question.id}>
            {questionIndex > 0 ? <View style={styles.questionDivider} /> : null}
            {question.header ? (
              <PodMarkdownLine text={question.header} style={styles.cardHeader} />
            ) : null}
            <PodMarkdownLine text={question.question} style={styles.cardQuestion} />
            {media.length ? <PodMediaCards items={media} /> : null}
            <View style={paired ? { flexDirection: 'row', gap: 8 } : undefined}>
              {question.options.map((option, index) => {
                const picked = chosen.includes(option.id)
                return (
                  <Pressable
                    key={option.id}
                    testID={choiceTestId(message.id, question.id, questionIndex, index)}
                    accessibilityRole={question.multiSelect ? 'checkbox' : 'radio'}
                    aria-checked={picked}
                    accessibilityState={{ checked: picked, disabled: !draft || draft.disabled }}
                    disabled={!draft || draft.disabled}
                    onPress={() => draft?.onPick(question, option.id)}
                    style={({ pressed }) => [
                      styles.choice,
                      paired && { flex: 1 },
                      pressed && styles.choicePressed,
                      picked && styles.choicePicked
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
                            <Text style={styles.recommendedText}>{chatJa.recommended}</Text>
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
            {draft && question.allowsFreeText ? (
              <OtherRow messageId={message.id} question={question} draft={draft} />
            ) : null}
            {typed ? (
              // Your own words, exactly as typed.
              <View style={[styles.choice, styles.choicePicked]}>
                <View style={[styles.choiceKey, styles.choiceKeyPicked]}>
                  <PencilIcon color={theme.pillButtonText} size={11} />
                </View>
                <View style={styles.choiceBody}>
                  <Text style={[styles.choiceLabel, styles.choiceLabelPicked]}>{typed}</Text>
                </View>
              </View>
            ) : null}
            {!draft && message.kind === 'ask'
              ? (message.answeredAttachments?.[question.id] ?? []).map((path) => {
                  const target = podMediaTarget(path)
                  return target ? (
                    <PodMediaCards key={path} items={[target]} />
                  ) : (
                    <View key={path} style={[styles.choice, styles.choicePicked]}>
                      <Text selectable style={[styles.choiceBody, styles.choiceLabel]}>
                        {chatJa.attachedFile(podAnswerAttachmentName(path))}
                      </Text>
                    </View>
                  )
                })
              : null}
          </View>
        )
      })}
    </>
  )
}
