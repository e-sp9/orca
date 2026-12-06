// An inline HTML document from the bot, in a WebView. The page is wrapped in the official visual
// shell, whose CSP blocks network access, so a page can only draw itself. Navigation is decided here
// alone: `originWhitelist` lets every URL through to `onShouldStartLoadWithRequest` (an origin it
// rejected would go to the OS through Linking.openURL), and that refuses all but the document itself.
// No message bridge and no injected script: the page can't reach the app.
import { useMemo } from 'react'
import { WebView } from 'react-native-webview'
import {
  buildNativeChatVisualDocument,
  newNativeChatVisualChannel
} from '../../../../src/shared/native-chat/visuals/native-chat-visual-shell'
import {
  POD_VISUAL_DOCUMENT_URL,
  podVisualDocumentForWebView,
  podVisualFrameAllows
} from '../core/pod-visual-navigation'
import type { PodThemeMode } from './pod-theme'

const EVERY_ORIGIN = ['*']

export function PodVisualFrame({ html, mode }: { html: string; mode: PodThemeMode }) {
  const document = useMemo(
    () =>
      podVisualDocumentForWebView(
        buildNativeChatVisualDocument({
          html,
          channel: newNativeChatVisualChannel(),
          theme: { colorScheme: mode, tokens: {} }
        })
      ),
    [html, mode]
  )
  return (
    <WebView
      originWhitelist={EVERY_ORIGIN}
      source={{ html: document, baseUrl: POD_VISUAL_DOCUMENT_URL }}
      onShouldStartLoadWithRequest={(request) => podVisualFrameAllows(request.url)}
      setSupportMultipleWindows={false}
      javaScriptCanOpenWindowsAutomatically={false}
      allowFileAccess={false}
      allowFileAccessFromFileURLs={false}
      allowUniversalAccessFromFileURLs={false}
      style={{ flex: 1, backgroundColor: 'transparent' }}
    />
  )
}
