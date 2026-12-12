import { mediaJa } from '../locales/pod-media-ja'
// An image the host keeps (a bot's screenshot, an item's attachment): read through the facade, with
// a quiet named box while it loads or draws, the same box saying so when it can't be read or the
// phone can't draw it, and a tap to see it large.
import { useEffect, useState } from 'react'
import {
  Image,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent,
  type ViewStyle
} from 'react-native'
import { ImageIcon } from './PodIcons'
import { usePodTheme } from './pod-theme'

/** Reads a host image; `signal` aborts the read when the image leaves the screen. */
export type PodImageLoader = (
  path: string,
  signal: AbortSignal,
  refresh?: boolean
) => Promise<string | null>
export type PodImagePreview = {
  name: string
  path: string | null
  previewUri: string | null
  loadImage: PodImageLoader
}
export type PodOpenImage = (image: PodImagePreview, event: GestureResponderEvent) => void

export function usePodHostImage({ path, previewUri, loadImage }: Omit<PodImagePreview, 'name'>) {
  const [attempt, retry] = useState(0)
  const [state, setState] = useState<
    { kind: 'loading' } | { kind: 'ready'; uri: string } | { kind: 'failed' }
  >(() =>
    previewUri
      ? { kind: 'ready', uri: previewUri }
      : path
        ? { kind: 'loading' }
        : { kind: 'failed' }
  )

  useEffect(() => {
    if (previewUri && (!attempt || !path)) {
      setState({ kind: 'ready', uri: previewUri })
      return
    }
    if (!path) {
      setState({ kind: 'failed' })
      return
    }
    // Leaving the screen (or a new path) aborts the read, so it stops taking the host's time.
    const reading = new AbortController()
    setState({ kind: 'loading' })
    loadImage(path, reading.signal, attempt > 0)
      .catch(() => null)
      .then((uri) => {
        if (!reading.signal.aborted) {
          setState(uri ? { kind: 'ready', uri } : { kind: 'failed' })
        }
      })
    return () => {
      reading.abort()
    }
  }, [path, previewUri, loadImage, attempt])

  return {
    state,
    attempt,
    retry: () => {
      if (path) {
        setState({ kind: 'loading' })
      }
      retry((number) => number + 1)
    }
  }
}

function basename(path: string | null): string {
  return path ? (path.split('/').pop() ?? path) : '画像'
}

export function PodHostImage({
  path,
  name = basename(path),
  previewUri,
  loadImage,
  onOpen,
  width = 240,
  height = 150,
  testID
}: {
  name?: string
  path: string | null
  /** Already on the phone (a screenshot just sent): no host read. */
  previewUri: string | null
  loadImage: PodImageLoader
  onOpen: PodOpenImage
  width?: number
  height?: number
  testID?: string
}) {
  const theme = usePodTheme()
  const { state, attempt, retry } = usePodHostImage({ path, previewUri, loadImage })
  const uri = state.kind === 'ready' ? state.uri : null
  return (
    <PodImageFrame
      key={`${attempt}:${uri ? 'image' : 'empty'}`}
      onRetry={retry}
      uri={uri}
      name={name}
      loading={state.kind === 'loading'}
      onOpen={
        uri ? (event) => onOpen({ previewUri: uri, path, name, loadImage }, event) : undefined
      }
      testID={testID}
      frameStyle={{
        width,
        maxWidth: '100%',
        height,
        borderRadius: 18,
        borderWidth: 1,
        borderColor: theme.borderStrong,
        backgroundColor: theme.surfaceSoft
      }}
    />
  )
}

export function PodImageFrame({
  uri,
  name,
  loading = false,
  onRetry,
  contain = false,
  onOpen,
  testID,
  frameStyle
}: {
  uri: string | null
  name: string
  loading?: boolean
  onRetry?: () => void
  contain?: boolean
  onOpen?: (event: GestureResponderEvent) => void
  testID?: string
  frameStyle?: ViewStyle
}) {
  const [decoded, setDecoded] = useState<'loading' | 'ready' | 'failed'>('loading')
  const format =
    uri && Platform.OS !== 'web'
      ? /^data:image\/(svg|gif|webp|avif|x-icon)(?:\+xml)?;/i.exec(uri)?.[1]?.toUpperCase()
      : null
  const kind = format ? 'ready' : uri ? decoded : loading ? 'loading' : 'failed'
  const canRetry = kind === 'failed' && Boolean(onRetry)
  const canOpen = kind === 'ready' && onOpen !== undefined
  return (
    <Pressable
      testID={testID ? `${testID}-${kind}` : undefined}
      accessible
      accessibilityRole={canRetry ? 'button' : canOpen ? 'imagebutton' : 'image'}
      accessibilityLabel={
        canRetry
          ? mediaJa.retryImage(name)
          : canOpen
            ? mediaJa.enlargeImage(name)
            : kind === 'ready'
              ? name
              : `${name}（${kind === 'loading' ? '読み込み中' : '表示できません'}）`
      }
      disabled={!canOpen && !canRetry}
      onPress={canRetry ? onRetry : onOpen}
      style={[styles.clip, contain ? styles.viewer : frameStyle]}
    >
      {kind !== 'ready' ? (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.placeholder]}>
          <Label
            name={name}
            note={
              kind === 'loading'
                ? '読み込み中…'
                : canRetry
                  ? '表示できません。タップで再読み込み'
                  : '画像を表示できません'
            }
          />
        </View>
      ) : null}
      {format ? (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.placeholder]}>
          <Label name={name} note={format} badge />
        </View>
      ) : uri && kind !== 'failed' ? (
        <Image
          source={{ uri }}
          style={styles.image}
          resizeMode={contain ? 'contain' : 'cover'}
          onLoad={() => setDecoded('ready')}
          onError={() => setDecoded('failed')}
        />
      ) : null}
    </Pressable>
  )
}

/** A quiet picture icon, the file's name and what is happening to it. */
function Label({ name, note, badge }: { name: string; note: string; badge?: boolean }) {
  const theme = usePodTheme()
  return (
    <>
      <ImageIcon color={theme.ink3} />
      <Text numberOfLines={1} ellipsizeMode="middle" style={[styles.name, { color: theme.ink2 }]}>
        {name}
      </Text>
      <Text
        style={[
          styles.note,
          { color: theme.ink3 },
          badge && {
            color: theme.ink2,
            backgroundColor: theme.chipBg,
            borderRadius: 9,
            paddingHorizontal: 8,
            paddingVertical: 2
          }
        ]}
      >
        {note}
      </Text>
    </>
  )
}

const styles = StyleSheet.create({
  clip: { overflow: 'hidden' },
  viewer: { flex: 1 },
  image: { width: '100%', height: '100%' },
  placeholder: { alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: 12 },
  name: { fontSize: 12.5, maxWidth: '100%' },
  note: { fontSize: 11.5 }
})
