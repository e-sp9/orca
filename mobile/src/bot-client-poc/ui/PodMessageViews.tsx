// What a chat draws: grey bot bubbles on the left, black pills on the right, and the cards the bot
// asks through (A/B/C choices, an approval draft, an HTML document) right inside the conversation.
import { Image, Pressable, Text, View } from 'react-native'
import type {
  PodImageMessage,
  PodMessage,
  PodTextMessage,
  PodVisualMessage
} from '../core/pod-chat-model'
import { DocIcon, ImageIcon } from './PodIcons'
import { PodApprovalCard, PodAskCard, type PodAnswerHandler } from './PodPromptCards'
import { usePodMessageStyles } from './pod-message-styles'
import { usePodTheme } from './pod-theme'

export type PodMessageHandlers = {
  onAnswer: PodAnswerHandler
  onOpenVisual: (visual: PodVisualMessage) => void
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
      return <ImageBubble message={message} />
    case 'visual':
      return <VisualCard message={message} onOpen={handlers.onOpenVisual} />
    case 'ask':
      return <PodAskCard message={message} onAnswer={handlers.onAnswer} />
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

function basename(path: string | null): string {
  return path ? (path.split('/').pop() ?? path) : '画像'
}

function ImageBubble({ message }: { message: PodImageMessage }) {
  const styles = usePodMessageStyles()
  const theme = usePodTheme()
  const user = message.role === 'user'
  return (
    <View style={[styles.imageWrap, user ? styles.alignEnd : styles.alignStart]}>
      {message.previewUri ? (
        <Image source={{ uri: message.previewUri }} style={styles.image} resizeMode="cover" />
      ) : (
        <View style={styles.imagePlaceholder}>
          <ImageIcon color={theme.ink2} />
          <Text numberOfLines={1} style={styles.imageName}>
            {basename(message.path)}
          </Text>
        </View>
      )}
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
