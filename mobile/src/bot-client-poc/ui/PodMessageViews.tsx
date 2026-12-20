import type { GestureResponderEvent } from 'react-native'
import {
  createContext,
  useContext,
  memo,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef
} from 'react'
import { Text, View } from 'react-native'
import { PodBotCardView } from './PodBotCardView'
import { PodBotGlyph } from './PodBotGlyph'

import { usePodTheme } from './pod-theme'
import { podValidTime } from '../core/pod-time'
import { podParseMarkdown } from '../core/pod-markdown'
import { podCloseStreamingTail } from '../core/pod-markdown-layout'
import { podIsWaiting } from '../core/pod-waiting-jump'
import type {
  PodGlyph,
  PodImageMessage,
  PodMessage,
  PodTextMessage,
  PodTranscript,
  PodVisualMessage
} from '../core/pod-chat-model'
import type { PodTimelineEntry, PodTimelineGap } from '../core/pod-timeline'
import { PodHostImage, type PodImageLoader, type PodOpenImage } from './PodHostImage'
import { PodMediaContext, VisualCard } from './PodMediaCards'

import { PodReplyReveal, type PodRevealArrival } from './PodReplyReveal'
import { PodMarkdown } from './PodMarkdown'
import { PodApprovalCard, PodAskCard, type PodPromptControls } from './PodPromptCards'
import { usePodMessageStyles } from './pod-message-styles'
import type { PodSpeechTurn } from '../speech/pod-speech-turns'
import { PodSpeechReplyButton } from './PodSpeechControls'
import { usePodSpeechTurns } from './use-pod-speech-chat'

type Author = { name: string; glyph: PodGlyph }
function ReplyHeading({
  author,
  at,
  turn
}: {
  author: Author
  at: number | null
  turn?: PodSpeechTurn
}) {
  const theme = usePodTheme()
  const styles = usePodMessageStyles()
  const date = at === null || podValidTime(at) === null ? null : new Date(at)
  return (
    <View style={styles.author}>
      <PodBotGlyph size={23} glyph={author.glyph} ringColor={theme.bg} />
      <Text numberOfLines={1} style={styles.authorName}>
        {author.name}
      </Text>
      {date ? (
        <Text style={styles.authorTime}>
          {date.getHours()}:{String(date.getMinutes()).padStart(2, '0')}
        </Text>
      ) : null}
      {turn ? <PodSpeechReplyButton turn={turn} /> : null}
    </View>
  )
}

export type PodMessageHandlers = PodPromptControls & {
  onOpenVisual: (visual: PodVisualMessage, event: GestureResponderEvent) => void
  /** Reads a host image for the open chat (its workspace is the adapter's business). */
  loadImage: PodImageLoader
  onOpenImage: PodOpenImage
}

const ReplyStart = createContext<PodRevealArrival | undefined>(undefined)

export function PodTimelineView({
  arrival,
  author,
  entries,
  handlers,
  highlightId,
  onRowLayout,
  replying = false,
  replyTurns
}: {
  author?: Author
  arrival?: PodRevealArrival
  entries: readonly PodTimelineEntry[]
  handlers: PodMessageHandlers
  /** The bot is still replying: its running turn has no speaker yet. */
  replying?: boolean
  /** Which turn each bot row is in, and how it ended: speakers go on finished turns only. */
  replyTurns?: PodTranscript['replyTurns']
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
  const turns = usePodSpeechTurns(entries, replying, replyTurns)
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
            <ReplyStart.Provider
              key={entry.message.id}
              value={arrival?.id === entry.message.id ? arrival : undefined}
            >
              <MessageRow
                message={entry.message}
                author={entry.side === 'bot' && entry.gap !== 'group' ? author : undefined}
                gap={entry.gap}
                turn={turns.get(entry.message.id)}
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
            </ReplyStart.Provider>
          )
        )}
      </PodMediaContext.Provider>
    ),
    [actions, arrival, author, entries, highlightId, layout, prompts, styles, turns]
  )
}

const MessageRow = memo(function MessageRow({
  message,
  author,
  gap,
  turn,
  highlight,
  handlers,
  onRowLayout
}: {
  message: PodMessage
  author?: Author
  gap: PodTimelineGap
  turn?: PodSpeechTurn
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
      {author ? <ReplyHeading author={author} at={message.at} turn={turn} /> : null}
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
    case 'bot-card':
      return <PodBotCardView message={message} />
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
  const arrival = useContext(ReplyStart)
  const blocks = useMemo(
    () => podParseMarkdown(message.streaming ? podCloseStreamingTail(message.text) : message.text),
    [message.text, message.streaming]
  )
  return (
    <View style={styles.botBubble} testID={`pod-msg-${message.id}`}>
      <PodReplyReveal length={message.text.length} arrival={arrival}>
        <PodMarkdown text={message.text} blocks={blocks} streaming={message.streaming} selectable />
      </PodReplyReveal>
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
