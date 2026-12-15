import { usePodHostImage, type PodImagePreview } from './PodHostImage'
import { PodImageViewer } from './PodImageViewer'
import { mediaJa } from '../locales/pod-media-ja'
import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import type { PodVisualRead } from '../core/pod-chat-model'
import { POD_MIN_TAP_TARGET, usePodTheme, type PodThemeMode } from './pod-theme'
import { PodVisualDocument } from './PodVisualDocument'

export type PodDocumentProps = {
  read: Extract<PodVisualRead, { kind: 'ready' }>
  mode: PodThemeMode
  onFailed: () => void
}

export function PodVisualFrame({
  read,
  mode,
  onRetry
}: {
  read: PodVisualRead | null
  mode: PodThemeMode
  onRetry: () => void
}) {
  const [failed, setFailed] = useState(false)
  if (read?.kind === 'ready' && !failed) {
    return <PodVisualDocument read={read} mode={mode} onFailed={() => setFailed(true)} />
  }
  const note = !read
    ? mediaJa.loading
    : read.kind === 'unavailable'
      ? mediaJa.readFailure[read.reason]
      : mediaJa.documentFailed
  return <MediaStatus note={note} onRetry={read ? onRetry : undefined} />
}

export function PodFullImage(image: PodImagePreview) {
  const { state, retry, attempt, discard } = usePodHostImage(image)
  const [failed, setFailed] = useState<number>()
  if (state.kind === 'loading') {
    return <MediaStatus note={mediaJa.loading} />
  }
  if (state.kind === 'failed' || failed === attempt) {
    return <MediaStatus note={mediaJa.imageFailed} onRetry={retry} />
  }
  return (
    <PodImageViewer
      key={attempt}
      uri={state.uri}
      name={image.name}
      onError={() => {
        discard()
        setFailed(attempt)
      }}
    />
  )
}

function MediaStatus({ note, onRetry }: { note: string; onRetry?: () => void }) {
  const theme = usePodTheme()
  return (
    <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', gap: 12, padding: 16 }}>
      <Text style={{ fontSize: 14, textAlign: 'center', color: theme.ink2 }}>{note}</Text>
      {onRetry ? (
        <Pressable
          accessibilityRole="button"
          onPress={onRetry}
          style={{
            minHeight: POD_MIN_TAP_TARGET,
            justifyContent: 'center',
            paddingHorizontal: 16,
            borderRadius: 16,
            backgroundColor: theme.surfaceSoft
          }}
        >
          <Text style={{ color: theme.ink, fontSize: 14 }}>{mediaJa.retry}</Text>
        </Pressable>
      ) : null}
    </View>
  )
}
