import { useMemo } from 'react'
import { WebView } from 'react-native-webview'
import { randomV4Uuid } from '../../platform/random-v4-uuid'
import {
  POD_VISUAL_DOCUMENT_URL,
  podVisualDocument,
  podVisualEscaped,
  podVisualFrameAllows
} from '../core/pod-visual-navigation'
import type { PodDocumentProps } from './PodVisualFrame'

// Let the navigation callback refuse schemes in place. A whitelist miss would open them in the OS.
const EVERY_ORIGIN = ['*']

export function PodVisualDocument({ read, mode, onFailed }: PodDocumentProps) {
  const { token, source } = useMemo(() => {
    const token = randomV4Uuid()
    return {
      token,
      source: {
        html: podVisualDocument(read, mode, randomV4Uuid(), token),
        baseUrl: POD_VISUAL_DOCUMENT_URL
      }
    }
  }, [read, mode])
  return (
    <WebView
      source={source}
      originWhitelist={EVERY_ORIGIN}
      onShouldStartLoadWithRequest={(request) => podVisualFrameAllows(request.url)}
      onMessage={({ nativeEvent }) => {
        if (podVisualEscaped(nativeEvent.data, token)) {
          onFailed()
        }
      }}
      onError={onFailed}
      onRenderProcessGone={onFailed}
      onContentProcessDidTerminate={onFailed}
      startInLoadingState
      thirdPartyCookiesEnabled={false}
      sharedCookiesEnabled={false}
      domStorageEnabled={false}
      geolocationEnabled={false}
      setSupportMultipleWindows={false}
      javaScriptCanOpenWindowsAutomatically={false}
      allowFileAccess={false}
      allowFileAccessFromFileURLs={false}
      allowUniversalAccessFromFileURLs={false}
      mixedContentMode="never"
      style={{ flex: 1, backgroundColor: 'transparent' }}
    />
  )
}
