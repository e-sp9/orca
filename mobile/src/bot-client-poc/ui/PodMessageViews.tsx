import type { GestureResponderEvent } from 'react-native'
// What a chat draws: a quiet time line where a day starts or after a pause, bot bubbles on the left
// and your own on the right (close together within a run, apart where the turn passes; a short line
// as a compact pill), and the cards the bot asks through (A/B/C choices, an approval, an HTML
// document) right inside the conversation.
import { useMemo } from 'react'
import { Pressable, Text, View } from 'react-native'
import { podIsPillReply, podIsPillText } from '../core/pod-bubble-shape'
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
import { PodApprovalCard, PodAskCard, type PodPromptControls } from './PodPromptCards'
import { usePodMessageStyles } from './pod-message-styles'
import { usePodTheme } from './pod-theme'

export type PodMessageHandlers = PodPromptControls & {
  onOpenVisual: (visual: PodVisualMessage, event: GestureResponderEvent) => void
  /** Reads a host image for the open chat (its workspace is the adapter's business). */
  loadImage: PodImageLoader
  onOpenImage: (uri: string, name: string, event: GestureResponderEvent) => void
}

export function PodTimelineView({
  entries,
  handlers,
  highlightId,
  onRowLayout
}: {
  entries: readonly PodTimelineEntry[]
  handlers: PodMessageHandlers
  /** The row a search inside the chat stopped on: a soft band behind it. */
  highlightId?: string | null
  /** Where each row sits in the scroll content (top and height): a waiting card is jumped back to,
   *  and a search hit is scrolled to. */
  onRowLayout?: (id: string, top: number, height: number, waiting: boolean) => void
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
              onRowLayout
                ? (event) =>
                    onRowLayout(
                      entry.message.id,
                      event.nativeEvent.layout.y,
                      event.nativeEvent.layout.height,
                      podIsWaiting(entry.message)
                    )
                : undefined
            }
          >
            {entry.message.id === highlightId ? (
              <View
                testID={`pod-search-hit-${entry.message.id}`}
                pointerEvents="none"
                style={styles.searchHit}
              />
            ) : null}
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
      return (
        <PodApprovalCard
          message={message}
          onAnswer={handlers.onAnswer}
          answers={handlers.answers}
          onToggleDetail={handlers.onToggleDetail}
        />
      )
  }
}

function TextBubble({ message }: { message: PodTextMessage }) {
  const styles = usePodMessageStyles()
  if (message.role === 'user') {
    // Your own words are shown exactly as typed: `**` and `_` stay.
    return (
      <View
        style={[styles.userBubble, podIsPillText(message.text) && styles.bubblePill]}
        testID={`pod-msg-${message.id}`}
      >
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
  const wide = podMarkdownIsWide(blocks)
  return (
    <View
      style={[
        styles.botBubble,
        wide && styles.botBubbleWide,
        !wide && podIsPillReply(blocks) && styles.bubblePill
      ]}
      testID={`pod-msg-${message.id}`}
    >
      <PodMarkdown text={message.text} blocks={blocks} streaming={message.streaming} selectable />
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
  onOpen: (visual: PodVisualMessage, event: GestureResponderEvent) => void
}) {
  const styles = usePodMessageStyles()
  const theme = usePodTheme()
  return (
    <Pressable
      testID={`pod-visual-${message.id}`}
      accessibilityRole="button"
      accessibilityLabel={`${message.title ?? message.file} を開く`}
      onPress={(event) => onOpen(message, event)}
      style={({ pressed }) => [styles.fileCard, pressed && styles.fileCardPressed]}
    >
      <View style={styles.fileIcon}>
        <DocIcon color={theme.ink3} size={19} />
      </View>
      <View style={styles.fileBody}>
        <Text numberOfLines={1} style={styles.fileTitle}>
          {message.title ?? message.file}
        </Text>
        <Text numberOfLines={1} ellipsizeMode="middle" style={styles.fileMeta}>
          HTML · {message.title ? message.file : 'タップで開く'}
        </Text>
      </View>
    </Pressable>
  )
}
