// What a chat draws: a quiet time line where a day starts or after a pause, grey bot bubbles on the
// left and ink bubbles on the right (close together within a run, apart where the turn passes), and
// the cards the bot asks through (A/B/C choices, an approval draft, an HTML document) right inside
// the conversation.
import { useMemo } from 'react'
import { Pressable, Text, View } from 'react-native'
import { podParseMarkdown } from '../core/pod-markdown'
import { podCloseStreamingTail, podMarkdownIsWide } from '../core/pod-markdown-layout'
import { podIsWaiting } from '../core/pod-waiting-jump'
import type {
  PodImageMessage,
  PodMessage,
  PodTextMessage,
  PodVisualMessage
} from '../core/pod-chat-model'
import type { PodTimelineEntry, PodTimelineGap } from '../core/pod-timeline'
import { PodHostImage, type PodImageLoader } from './PodHostImage'
import { DocIcon } from './PodIcons'
import { PodMarkdown } from './PodMarkdown'
import { PodApprovalCard, PodAskCard, type PodAnswerHandler } from './PodPromptCards'
import { usePodMessageStyles } from './pod-message-styles'
import { usePodTheme } from './pod-theme'

export type PodMessageHandlers = {
  onAnswer: PodAnswerHandler
  onOpenVisual: (visual: PodVisualMessage) => void
  /** Reads a host image for the open chat (its workspace is the adapter's business). */
  loadImage: PodImageLoader
  onOpenImage: (uri: string, name: string) => void
}

export function PodTimelineView({
  entries,
  handlers,
  onWaitingLayout
}: {
  entries: readonly PodTimelineEntry[]
  handlers: PodMessageHandlers
  /** Where each waiting card sits in the scroll content (top and height), for jumping back to a card. */
  onWaitingLayout?: (id: string, top: number, height: number) => void
}) {
  const styles = usePodMessageStyles()
  const gapStyle: Record<PodTimelineGap, object> = {
    none: styles.gapNone,
    group: styles.gapGroup,
    turn: styles.gapTurn
  }
  return (
    <>
      {entries.map((entry) =>
        entry.kind === 'time' ? (
          <Text key={entry.id} style={styles.timeLabel} accessibilityRole="header">
            {entry.label}
          </Text>
        ) : (
          <View
            key={entry.message.id}
            style={gapStyle[entry.gap]}
            onLayout={
              onWaitingLayout && podIsWaiting(entry.message)
                ? (event) =>
                    onWaitingLayout(
                      entry.message.id,
                      event.nativeEvent.layout.y,
                      event.nativeEvent.layout.height
                    )
                : undefined
            }
          >
            <PodMessageView message={entry.message} handlers={handlers} />
          </View>
        )
      )}
    </>
  )
}

export function PodMessageView({
  message,
  handlers
}: {
  message: PodMessage
  handlers: PodMessageHandlers
}) {
  switch (message.kind) {
    case 'text':
      return <TextBubble message={message} />
    case 'image':
      return <ImageBubble message={message} handlers={handlers} />
    case 'visual':
      return <VisualCard message={message} onOpen={handlers.onOpenVisual} />
    case 'ask':
    case 'item-ask':
      return <PodAskCard message={message} handlers={handlers} />
    case 'approval':
      return <PodApprovalCard message={message} onAnswer={handlers.onAnswer} />
  }
}

function TextBubble({ message }: { message: PodTextMessage }) {
  const styles = usePodMessageStyles()
  if (message.role === 'user') {
    // Your own words are shown exactly as typed: `**` and `_` stay.
    return (
      <View style={styles.userBubble} testID={`pod-msg-${message.id}`}>
        <Text selectable style={styles.userText}>
          {message.text}
          {message.streaming ? <Text style={styles.caret}> ▍</Text> : null}
        </Text>
      </View>
    )
  }
  return <BotTextBubble message={message} />
}

/** A bot's reply, drawn from its Markdown. */
function BotTextBubble({ message }: { message: PodTextMessage }) {
  const styles = usePodMessageStyles()
  const blocks = useMemo(
    () => podParseMarkdown(message.streaming ? podCloseStreamingTail(message.text) : message.text),
    [message.text, message.streaming]
  )
  return (
    <View
      style={[styles.botBubble, podMarkdownIsWide(blocks) && styles.botBubbleWide]}
      testID={`pod-msg-${message.id}`}
    >
      <PodMarkdown text={message.text} blocks={blocks} streaming={message.streaming} selectable />
    </View>
  )
}

export function PodTypingBubble() {
  const styles = usePodMessageStyles()
  return (
    <View
      style={[styles.botBubble, styles.typing]}
      testID="pod-typing"
      accessibilityLabel="返信を書いています"
    >
      <View style={styles.typingDot} />
      <View style={styles.typingDot} />
      <View style={styles.typingDot} />
    </View>
  )
}

function ImageBubble({
  message,
  handlers
}: {
  message: PodImageMessage
  handlers: PodMessageHandlers
}) {
  const styles = usePodMessageStyles()
  return (
    <View style={message.role === 'user' ? styles.alignEnd : styles.alignStart}>
      <PodHostImage
        testID={`pod-image-${message.id}`}
        path={message.path}
        previewUri={message.previewUri}
        loadImage={handlers.loadImage}
        onOpen={handlers.onOpenImage}
      />
    </View>
  )
}

function VisualCard({
  message,
  onOpen
}: {
  message: PodVisualMessage
  onOpen: (visual: PodVisualMessage) => void
}) {
  const styles = usePodMessageStyles()
  const theme = usePodTheme()
  return (
    <Pressable
      testID={`pod-visual-${message.id}`}
      accessibilityRole="button"
      accessibilityLabel={`${message.title ?? message.file} を開く`}
      onPress={() => onOpen(message)}
      style={({ pressed }) => [styles.fileCard, pressed && { backgroundColor: theme.surfaceSoft }]}
    >
      <View style={styles.fileIcon}>
        <DocIcon color={theme.ink2} />
      </View>
      <View style={styles.fileBody}>
        <Text numberOfLines={2} style={styles.fileTitle}>
          {message.title ?? message.file}
        </Text>
        <Text numberOfLines={1} style={styles.fileMeta}>
          HTML 資料 · {message.title ? message.file : 'タップで開く'}
        </Text>
      </View>
    </Pressable>
  )
}
