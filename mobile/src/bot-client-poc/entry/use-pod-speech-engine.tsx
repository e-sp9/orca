// Reading aloud on the phone: chibi-runtime runs in a hidden WebView (Hermes has no WebAssembly or
// Web Worker), on the speech page the Sabo plugin put in the app's assets, and Android's audio track
// plays what it returns. Nothing loads until the first time reading is wanted (hands-free on, or a
// reply's speaker tapped): then the page mounts and the model downloads once, into the page's Cache
// Storage, where every later start finds it.
import type { ReactElement } from 'react'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { File } from 'expo-file-system'
import { WebView } from 'react-native-webview'
import { createPodSpeechBridge, podSpeechReply } from '../speech/pod-speech-bridge'
import { createPodSpeechSession } from '../speech/pod-speech-session'
import type { PodSpeechValue } from '../ui/pod-speech-context'
import { POD_CHAT_DEMO_ENABLED } from './pod-chat-entry-flag'
import { podSpeechNativePlayer } from './pod-speech-native-player'

/** The page's origin: https, so it is a secure context with Cache Storage (build-pod-speech-engine.cjs). */
const PAGE_ORIGIN = 'https://sabo-speech.invalid'
const PAGE_URL = `${PAGE_ORIGIN}/`
const ENGINE = 'asset:///sabo-speech/engine.html'
const GENERATION_MARK = '"__POD_SPEECH_GENERATION__"'
const isText = (audio: unknown): audio is string => typeof audio === 'string'

/** A message from the page: its generation and type, and the whole of it for the bridge. */
function pageMessage(data: string): { generation: unknown; type: unknown; value: object } | null {
  let value: unknown
  try {
    value = JSON.parse(data)
  } catch {
    return null
  }
  if (typeof value !== 'object' || value === null) {
    return null
  }
  const fields = new Map<string, unknown>(Object.entries(value))
  return { generation: fields.get('generation'), type: fields.get('type'), value }
}

export function usePodSpeechEngine(): {
  speech: PodSpeechValue | undefined
  host: ReactElement | null
} {
  const view = useRef<WebView>(null)
  const mounted = useRef(false)
  const generation = useRef(0)
  const [page, setPage] = useState<{ generation: number; html: string } | null>(null)
  const bridge = useMemo(() => {
    const created = createPodSpeechBridge<string>({
      wake() {
        const mine = ++generation.current
        void new File(ENGINE).text().then(
          (html) => {
            if (mounted.current && mine === generation.current) {
              setPage({ generation: mine, html: html.replace(GENERATION_MARK, String(mine)) })
            }
          },
          () => created.lost('The speech page is missing from this build')
        )
      },
      send(command) {
        if (!view.current) {
          throw new Error('The speech page is not mounted')
        }
        const line = JSON.stringify(JSON.stringify(command))
        view.current.injectJavaScript(`window.podSpeech&&window.podSpeech(${line});true;`)
      }
    })
    return created
  }, [])
  const session = useMemo(() => {
    const player = podSpeechNativePlayer()
    return player
      ? createPodSpeechSession({
          engine: bridge.engine,
          player,
          // A demo build logs its timings, for the emulator check.
          onMetric: POD_CHAT_DEMO_ENABLED
            ? (metric) => console.info(`[sabo-speech] ${JSON.stringify(metric)}`)
            : undefined
        })
      : null
  }, [bridge])
  useLayoutEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      session?.dispose()
      bridge.lost()
    }
  }, [bridge, session])
  const speech = useMemo(() => (session ? { session } : undefined), [session])

  const restart = (stopped: number) => {
    if (mounted.current && stopped === generation.current) {
      generation.current += 1
      bridge.lost('The speech page stopped')
      setPage(null)
    }
  }
  const host = page ? (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.unseen}
    >
      <WebView
        key={page.generation}
        ref={view}
        originWhitelist={[PAGE_ORIGIN]}
        source={{ html: page.html, baseUrl: PAGE_URL }}
        onMessage={({ nativeEvent }) => {
          // Android's WebMessageListener supplies the origin, while legacy bridges send the URL.
          if (nativeEvent.url !== PAGE_ORIGIN && nativeEvent.url !== PAGE_URL) {
            return
          }
          const message = pageMessage(nativeEvent.data)
          if (!message || message.generation !== page.generation) {
            return
          }
          if (message.type === 'hello') {
            bridge.opened()
          } else if (message.type === 'lost') {
            restart(page.generation)
          } else {
            const reply = podSpeechReply(message.value, isText)
            if (reply) {
              bridge.receive(reply)
            }
          }
        }}
        onError={() => restart(page.generation)}
        onRenderProcessGone={() => restart(page.generation)}
        onShouldStartLoadWithRequest={(request) => request.url === PAGE_URL}
        setSupportMultipleWindows={false}
        javaScriptCanOpenWindowsAutomatically={false}
        allowFileAccess={false}
        allowFileAccessFromFileURLs={false}
        allowUniversalAccessFromFileURLs={false}
        webviewDebuggingEnabled={POD_CHAT_DEMO_ENABLED}
        style={styles.page}
      />
    </View>
  ) : null
  return { speech, host }
}

const styles = StyleSheet.create({
  unseen: { position: 'absolute', left: 0, top: 0, width: 1, height: 1, opacity: 0 },
  page: { width: 1, height: 1, backgroundColor: 'transparent' }
})
