// The canvas PodChat's native screen draws picked photos on: a WebView too small to see, holding
// the page from core/pod-image-canvas-bridge. It is brought up the first time a photo is picked
// and stays for the screen's life. The page gets no URL to load and no file access: the picture
// goes in as base64 and comes back as base64.
import type { ReactElement } from 'react'
import { useMemo, useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { WebView } from 'react-native-webview'
import {
  createPodImageCanvasBridge,
  POD_IMAGE_CANVAS_PAGE,
  podImageCanvasScript
} from '../core/pod-image-canvas-bridge'
import type { PodImageCanvas } from '../core/pod-image-fit'

const PAGE_URL = 'about:blank'
const PAGE = { html: POD_IMAGE_CANVAS_PAGE, baseUrl: PAGE_URL }
const EVERY_ORIGIN = ['*']

export function usePodImageCanvas(): { canvas: PodImageCanvas; host: ReactElement | null } {
  const view = useRef<WebView>(null)
  const [wanted, setWanted] = useState(false)
  const bridge = useMemo(
    () =>
      createPodImageCanvasBridge({
        wake: () => setWanted(true),
        send: (command) => {
          if (!view.current) {
            throw new Error('The image canvas is not mounted')
          }
          view.current.injectJavaScript(podImageCanvasScript(command))
        }
      }),
    []
  )
  // The page's process can be taken by the system: what waited fails, and a reload starts it again.
  const restart = (): void => {
    bridge.lost()
    view.current?.reload()
  }
  const host = wanted ? (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.unseen}
    >
      <WebView
        ref={view}
        originWhitelist={EVERY_ORIGIN}
        source={PAGE}
        onMessage={(event) => bridge.receive(event.nativeEvent.data)}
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
