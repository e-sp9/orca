import type { GestureResponderEvent } from 'react-native'
// What a chat draws: a quiet time line where a day starts or after a pause, bot bubbles on the left
// and your own on the right (close together within a run, apart where the turn passes; a short line
// as a compact pill), and the cards the bot asks through (A/B/C choices, an approval, an HTML
// document) right inside the conversation.
import { memo, useCallback, useLayoutEffect, useMemo, useRef } from 'react'
import { Text, View } from 'react-native'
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
import { PodHostImage, type PodImageLoader, type PodOpenImage } from './PodHostImage'
import { PodMediaContext, VisualCard } from './PodMediaCards'
import { podHasMedia } from '../core/pod-media'
import { PodMarkdown } from './PodMarkdown'
import { PodApprovalCard, PodAskCard, type PodPromptControls } from './PodPromptCards'
import { usePodMessageStyles } from './pod-message-styles'

export type PodMessageHandlers = PodPromptControls & {
  onOpenVisual: (visual: PodVisualMessage, event: GestureResponderEvent) => void
  /** Reads a host image for the open chat (its workspace is the adapter's business). */
  loadImage: PodImageLoader
  onOpenImage: PodOpenImage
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
  const latest = useRef({ handlers, onRowLayout })
  useLayoutEffect(() => {
    latest.current = { handlers, onRowLayout }
  })
  // A different loader invalidates host images, while opening media always uses the latest sheet.
  const { loadImage, answers } = handlers
  const actions = useMemo<PodMessageHandlers>(
    () => ({
      loadImage,
      onOpenVisual: (...args) => latest.current.handlers.onOpenVisual(...args),
      onOpenImage: (...args) => latest.current.handlers.onOpenImage(...args),
      onAnswer: (...args) => latest.current.handlers.onAnswer(...args),
      onToggleDetail: () => latest.current.handlers.onToggleDetail?.()
    }),
    [loadImage]
  )
  const prompts = useMemo(() => ({ ...actions, answers }), [actions, answers])
  const layout = useCallback(
    (id: string, top: number, height: number, waiting: boolean) =>
      latest.current.onRowLayout?.(id, top, height, waiting),
    []
  )
  return useMemo(
    () => (
      <PodMediaContext.Provider value={actions}>
        {entries.map((entry) =>
          entry.kind === 'time' ? (
            <Text key={entry.id} style={styles.timeLabel} accessibilityRole="header">
              {entry.label}
            </Text>
          ) : (
            <MessageRow
              key={entry.message.id}
              message={entry.message}
              gap={entry.gap}
              highlight={entry.message.id === highlightId}
              handlers={
                entry.message.kind === 'ask' ||
                entry.message.kind === 'item-ask' ||
                entry.message.kind === 'approval'
                  ? prompts
                  : actions
              }
              onRowLayout={layout}
            />
          )
        )}
      </PodMediaContext.Provider>
    ),
    [actions, entries, highlightId, layout, prompts, styles]
  )
}

const MessageRow = memo(function MessageRow({
  message,
  gap,
  highlight,
  handlers,
  onRowLayout
}: {
  message: PodMessage
  gap: PodTimelineGap
  highlight: boolean
  handlers: PodMessageHandlers
  onRowLayout: (id: string, top: number, height: number, waiting: boolean) => void
}) {
  const styles = usePodMessageStyles()
  const gapStyle =
    gap === 'none' ? styles.gapNone : gap === 'group' ? styles.gapGroup : styles.gapTurn
  return (
    <View
      style={gapStyle}
      onLayout={({ nativeEvent: { layout } }) =>
        onRowLayout(message.id, layout.y, layout.height, podIsWaiting(message))
      }
    >
      {highlight ? (
        <View
          testID={`pod-search-hit-${message.id}`}
          pointerEvents="none"
          style={styles.searchHit}
        />
      ) : null}
      {'itemHeading' in message && message.itemHeading ? (
        <Text style={styles.itemHeading} accessibilityRole="header">
          {message.itemHeading}
        </Text>
      ) : null}
      <PodMessageView message={message} handlers={handlers} />
    </View>
  )
})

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
  const wide = podMarkdownIsWide(blocks) || blocks.some(podHasMedia)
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
