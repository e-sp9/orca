// An image the host keeps (a bot's screenshot, an item's attachment): read through the facade, with
// a quiet named box while it loads or draws, the same box saying so when it can't be read or the
// phone can't draw it, and a tap to see it large.
import { useEffect, useState } from 'react'
import { Image, Pressable, StyleSheet, Text, View } from 'react-native'
import { ImageIcon } from './PodIcons'
import { usePodTheme } from './pod-theme'

/** Reads a host image; `signal` aborts the read when the image leaves the screen. */
export type PodImageLoader = (path: string, signal: AbortSignal) => Promise<string | null>

function basename(path: string | null): string {
  return path ? (path.split('/').pop() ?? path) : '画像'
}

export function PodHostImage({
  path,
  previewUri,
  loadImage,
  onOpen,
  width = 240,
  height = 150,
  testID
}: {
  path: string | null
  /** Already on the phone (a screenshot just sent): no host read. */
  previewUri: string | null
  loadImage: PodImageLoader
  onOpen: (uri: string, name: string) => void
  width?: number
  height?: number
  testID?: string
}) {
  const theme = usePodTheme()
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
    if (previewUri) {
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
    loadImage(path, reading.signal)
      .catch(() => null)
      .then((uri) => {
        if (!reading.signal.aborted) {
          setState(uri ? { kind: 'ready', uri } : { kind: 'failed' })
        }
      })
    return () => {
      reading.abort()
    }
  }, [path, previewUri, loadImage])

  // The picture itself can still fail on the phone (a format its decoder doesn't read) or take a
  // moment to draw: the frame says which, by name, instead of standing empty.
  const [drawn, setDrawn] = useState<{ uri: string; state: 'shown' | 'broken' } | null>(null)
  const name = basename(path)
  const box = {
    width,
    height,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: theme.borderStrong,
    backgroundColor: theme.surfaceSoft
  }
  const uri = state.kind === 'ready' ? state.uri : null
  const drawing = uri !== null && drawn?.uri === uri ? drawn.state : null
  if (uri !== null && drawing !== 'broken') {
    return (
      <Pressable
        testID={testID ? `${testID}-ready` : undefined}
        accessibilityRole="imagebutton"
        accessibilityLabel={`${name} を拡大`}
        onPress={() => onOpen(uri, name)}
        style={[box, styles.clip]}
      >
        {drawing === 'shown' ? null : (
          <View style={[StyleSheet.absoluteFill, styles.placeholder]}>
            <Label name={name} note="読み込み中…" />
          </View>
        )}
        <Image
          source={{ uri }}
          style={{ width, height }}
          resizeMode="cover"
          onLoad={() => setDrawn({ uri, state: 'shown' })}
          onError={() => setDrawn({ uri, state: 'broken' })}
        />
      </Pressable>
    )
  }
  const kind = state.kind === 'loading' ? 'loading' : 'failed'
  return (
    <View
      testID={testID ? `${testID}-${kind}` : undefined}
      accessible
      accessibilityRole="image"
      accessibilityLabel={`${name}（${kind === 'loading' ? '読み込み中' : '表示できません'}）`}
      style={[box, styles.placeholder]}
    >
      <Label name={name} note={kind === 'loading' ? '読み込み中…' : '画像を表示できません'} />
    </View>
  )
}

/** A quiet picture icon, the file's name and what is happening to it. */
function Label({ name, note }: { name: string; note: string }) {
  const theme = usePodTheme()
  return (
    <>
      <ImageIcon color={theme.ink3} />
      <Text numberOfLines={1} ellipsizeMode="middle" style={[styles.name, { color: theme.ink2 }]}>
        {name}
      </Text>
      <Text style={[styles.note, { color: theme.ink3 }]}>{note}</Text>
    </>
  )
}

const styles = StyleSheet.create({
  clip: { overflow: 'hidden' },
  placeholder: { alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: 12 },
  name: { fontSize: 12.5, maxWidth: '100%' },
  note: { fontSize: 11.5 }
})
