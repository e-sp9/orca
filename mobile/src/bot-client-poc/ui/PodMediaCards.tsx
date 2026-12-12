import { mediaJa } from '../locales/pod-media-ja'
import { createContext, useContext } from 'react'
import { Pressable, Text, View, type GestureResponderEvent } from 'react-native'
import { getRuntimePathBasename } from '../../../../src/shared/file-access/cross-platform-path'
import type { PodVisualMessage } from '../core/pod-chat-model'
import type { PodMedia } from '../core/pod-media'
import { PodHostImage, type PodImageLoader, type PodOpenImage } from './PodHostImage'
import { DocIcon } from './PodIcons'
import { usePodMessageStyles } from './pod-message-styles'
import { usePodTheme } from './pod-theme'

export type MediaActions = {
  onOpenVisual: (visual: PodVisualMessage, event: GestureResponderEvent) => void
  loadImage: PodImageLoader
  onOpenImage: PodOpenImage
}
export const PodMediaContext = createContext<MediaActions | null>(null)

function linkedVisual({ path, label }: PodMedia): PodVisualMessage {
  return {
    kind: 'visual',
    id: 'linked',
    file: getRuntimePathBasename(path),
    title: label,
    source: { kind: 'file', path },
    at: null
  }
}

export function openPodMedia(actions: MediaActions, media: PodMedia, event: GestureResponderEvent) {
  if (media.kind === 'html') {
    actions.onOpenVisual(linkedVisual(media), event)
  } else {
    actions.onOpenImage(
      { path: media.path, name: media.label, previewUri: null, loadImage: actions.loadImage },
      event
    )
  }
}

export function PodMediaCards({
  items,
  html,
  visuals
}: {
  items: PodMedia[]
  html?: string
  visuals?: PodVisualMessage[]
}) {
  const actions = useContext(PodMediaContext)
  if (!actions) {
    return null
  }
  return (
    <View style={{ gap: 8 }}>
      {visuals?.map((message) => (
        <VisualCard key={message.id} message={message} onOpen={actions.onOpenVisual} />
      ))}
      {items.map(({ path, label, kind }) =>
        kind === 'image' ? (
          <PodHostImage
            key={path}
            path={path}
            name={label}
            previewUri={null}
            loadImage={actions.loadImage}
            onOpen={actions.onOpenImage}
            testID="pod-markdown-image"
          />
        ) : (
          <VisualCard
            key={path}
            message={linkedVisual({ path, label, kind })}
            onOpen={actions.onOpenVisual}
          />
        )
      )}
      {html ? (
        <VisualCard
          message={{
            kind: 'visual',
            id: 'code',
            file: 'HTML',
            title: mediaJa.preview,
            source: { kind: 'code', html },
            at: null
          }}
          onOpen={actions.onOpenVisual}
        />
      ) : null}
    </View>
  )
}

export function VisualCard({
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
      accessibilityLabel={mediaJa.open(message.title ?? message.file)}
      onPress={(event) => onOpen(message, event)}
      style={({ pressed }) => [
        styles.fileCard,
        message.source && { width: '100%' },
        pressed && styles.fileCardPressed
      ]}
    >
      <View style={styles.fileIcon}>
        <DocIcon color={theme.ink3} size={19} />
      </View>
      <View style={styles.fileBody}>
        <Text numberOfLines={1} style={styles.fileTitle}>
          {message.title ?? message.file}
        </Text>
        <Text numberOfLines={1} ellipsizeMode="middle" style={styles.fileMeta}>
          {mediaJa.htmlCaption(
            message.title && message.title !== message.file && message.source?.kind !== 'code'
              ? message.file
              : undefined
          )}
        </Text>
      </View>
    </Pressable>
  )
}
