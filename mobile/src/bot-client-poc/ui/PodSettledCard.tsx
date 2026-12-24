// A card that is settled (answered, approved, sent back, cancelled): folded to a calm summary of
// what was asked, how it ended and the answer in a line or two, so the conversation stays easy to
// read back. A tap opens the card's own body (every choice, the plan or command, its images) under
// the summary, and another tap folds it again.
import { useMemo, useState, type ReactNode } from 'react'
import { Pressable, Text, View, type StyleProp, type TextStyle } from 'react-native'
import type { PodPromptMessage } from '../core/pod-chat-model'
import { podParseMarkdown } from '../core/pod-markdown'
import { podInlineSpans } from '../core/pod-markdown-layout'
import { podSpansText } from '../core/pod-markdown-model'
import {
  POD_SETTLED_LABEL,
  podSettledSummary,
  type PodSettledText
} from '../core/pod-prompt-summary'
import { ChevronDownIcon } from './PodIcons'
import { PodMarkdownLine } from './PodMarkdown'
import { usePodCardStyles } from './pod-card-styles'
import { usePodTheme } from './pod-theme'

/** How many lines of the answer the folded card shows. */
const SUMMARY_LINES = 2
/** Between the choices and typed words of one answer. */
const BETWEEN = '、'

function settledSpokenText({ text, markdown }: PodSettledText): string {
  return markdown ? podSpansText(podInlineSpans(podParseMarkdown(text))) : text
}

function SettledText({
  value,
  style,
  numberOfLines
}: {
  value: PodSettledText
  style: StyleProp<TextStyle>
  numberOfLines: number
}) {
  return value.markdown ? (
    <PodMarkdownLine text={value.text} style={style} numberOfLines={numberOfLines} />
  ) : (
    <Text style={style} numberOfLines={numberOfLines}>
      {value.text}
    </Text>
  )
}

export function PodSettledCard({
  message,
  testID,
  onToggle,
  children
}: {
  message: PodPromptMessage
  testID: string
  onToggle?: () => void
  /** The card's own body, drawn under the summary while it is open; null when it has none. */
  children: ReactNode
}) {
  const styles = usePodCardStyles()
  const theme = usePodTheme()
  const [open, setOpen] = useState(false)
  const summary = useMemo(() => podSettledSummary(message), [message])
  const label = POD_SETTLED_LABEL[summary.status]
  const lines = summary.lines.slice(0, SUMMARY_LINES)
  const head = (
    <>
      <View style={styles.settledTop}>
        <SettledText value={summary.heading} style={styles.settledHeading} numberOfLines={1} />
        {summary.status === 'ended-unknown' ? null : (
          <View style={styles.statusPill}>
            <View style={styles.statusDot} />
            <Text style={styles.statusText}>{label}</Text>
          </View>
        )}
        {children ? (
          <View style={[styles.settledChevron, open && styles.settledChevronOpen]}>
            <ChevronDownIcon color={theme.ink3} size={12} />
          </View>
        ) : null}
      </View>
      {summary.status === 'ended-unknown' ? <Text style={styles.settledLine}>{label}</Text> : null}
      {lines.map((line, index) => (
        <Text
          key={index}
          style={styles.settledLine}
          numberOfLines={lines.length > 1 ? 1 : SUMMARY_LINES}
        >
          {line.map((part, at) => (
            <Text key={at}>
              {at > 0 ? BETWEEN : null}
              {part.markdown ? <PodMarkdownLine text={part.text} style={null} /> : part.text}
            </Text>
          ))}
        </Text>
      ))}
    </>
  )
  if (!children) {
    // Nothing more to show than the summary: it is not a button.
    return (
      <View style={styles.settled} testID={testID}>
        <View style={styles.settledHead}>{head}</View>
      </View>
    )
  }
  return (
    <View style={styles.settled} testID={testID}>
      <Pressable
        testID={`pod-settled-toggle-${message.id}`}
        accessibilityRole="button"
        aria-expanded={open}
        accessibilityState={{ expanded: open }}
        accessibilityLabel={[
          settledSpokenText(summary.heading),
          label,
          ...lines.map((line) => line.map(settledSpokenText).join(BETWEEN)),
          open ? '詳細を閉じる' : '詳細を開く'
        ].join('、')}
        onPress={() => {
          onToggle?.()
          setOpen((value) => !value)
        }}
        style={({ pressed }) => [styles.settledHead, pressed && styles.settledHeadPressed]}
      >
        {head}
      </Pressable>
      {open ? (
        <>
          <View style={styles.divider} />
          {children}
        </>
      ) : null}
    </View>
  )
}
