// What a chat draws: grey bot bubbles on the left, black pills on the right, and the cards the bot
// asks through (A/B/C choices, an approval draft, an HTML document) right inside the conversation.
import { Pressable, Text, View } from 'react-native'
import type {
  PodImageMessage,
  PodMessage,
  PodTextMessage,
  PodVisualMessage
} from '../core/pod-chat-model'
import { PodHostImage, type PodImageLoader } from './PodHostImage'
import { DocIcon } from './PodIcons'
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
  const user = message.role === 'user'
  return (
    <View style={user ? styles.userBubble : styles.botBubble} testID={`pod-msg-${message.id}`}>
      <Text selectable style={user ? styles.userText : styles.botText}>
        {message.text}
        {message.streaming ? <Text style={styles.caret}> ▍</Text> : null}
      </Text>
    </View>
  )
}

export function PodTypingBubble() {
  const styles = usePodMessageStyles()
  return (
    <View style={[styles.botBubble, styles.typing]} testID="pod-typing">
      <Text style={styles.botText}>• • •</Text>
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
      onPress={() => onOpen(message)}
      style={styles.fileCard}
    >
      <View style={styles.fileIcon}>
        <DocIcon color={theme.ink} />
      </View>
      <View style={styles.fileBody}>
        <Text numberOfLines={1} style={styles.fileTitle}>
          {message.title ?? message.file}
        </Text>
        <Text numberOfLines={1} style={styles.fileMeta}>
          HTML資料 · {message.file} · タップで閲覧
        </Text>
      </View>
    </Pressable>
  )
}
