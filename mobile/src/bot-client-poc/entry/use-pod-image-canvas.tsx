import type { ReactElement } from 'react'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { WebView } from 'react-native-webview'
import { createPodImageCanvasBridge, podImageCanvasScript } from '../core/pod-image-canvas-bridge'
import { podImageCanvasPage } from '../core/pod-image-canvas-page'
import type { PodImageCanvas } from '../core/pod-image-fit'

const PAGE_ORIGIN = 'https://pod-image-canvas.invalid'
const PAGE_URL = `${PAGE_ORIGIN}/`
const CANVAS_ORIGINS = [PAGE_ORIGIN]

export function usePodImageCanvas(): { canvas: PodImageCanvas; host: ReactElement | null } {
  const view = useRef<WebView>(null)
  const mounted = useRef(false)
  const [generation, setGeneration] = useState<number | null>(null)
  const bridge = useMemo(
    () =>
      createPodImageCanvasBridge({
        wake: (active) => {
          if (!mounted.current) {
            throw new Error('The image canvas is not mounted')
          }
          setGeneration(active)
        },
        reset: setGeneration,
        send: (command) => {
          if (!view.current) {
            throw new Error('The image canvas is not mounted')
          }
          view.current.injectJavaScript(podImageCanvasScript(command))
        }
      }),
    []
  )
  useLayoutEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      bridge.lost()
    }
  }, [bridge])
  const page = useMemo(
    () => ({ html: podImageCanvasPage(generation ?? 0), baseUrl: PAGE_URL }),
    [generation]
  )
  const restart = (): void => {
    if (mounted.current && generation === bridge.generation) {
      setGeneration(bridge.lost())
    }
  }
  const host =
    generation !== null ? (
      <View
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={styles.unseen}
      >
        <WebView
          key={generation}
          ref={view}
          originWhitelist={CANVAS_ORIGINS}
          source={page}
          onMessage={({ nativeEvent }) => {
            // Android's WebMessageListener supplies the origin, while legacy bridges send the URL.
            if (nativeEvent.url === PAGE_ORIGIN || nativeEvent.url === PAGE_URL) {
              bridge.receive(nativeEvent.data, generation)
            }
          }}
          onError={restart}
          onShouldStartLoadWithRequest={(request) => request.url === PAGE_URL}
          onRenderProcessGone={restart}
          onContentProcessDidTerminate={restart}
          setSupportMultipleWindows={false}
          javaScriptCanOpenWindowsAutomatically={false}
          allowFileAccess={false}
          allowFileAccessFromFileURLs={false}
          allowUniversalAccessFromFileURLs={false}
          style={styles.page}
        />
      </View>
    ) : null
  return { canvas: bridge.canvas, host }
}

const styles = StyleSheet.create({
  unseen: { position: 'absolute', left: 0, top: 0, width: 1, height: 1, opacity: 0 },
  page: { width: 1, height: 1, backgroundColor: 'transparent' }
})
