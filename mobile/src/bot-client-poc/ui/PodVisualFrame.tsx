// An inline HTML document from the bot, in a WebView. The page is wrapped in the official visual
// shell, whose CSP blocks network access and navigation, so a page can only draw itself.
import { useMemo } from 'react'
import { WebView } from 'react-native-webview'
import {
  buildNativeChatVisualDocument,
  newNativeChatVisualChannel
} from '../../../../src/shared/native-chat/visuals/native-chat-visual-shell'
import type { PodThemeMode } from './pod-theme'

export function PodVisualFrame({ html, mode }: { html: string; mode: PodThemeMode }) {
  const document = useMemo(
    () =>
      buildNativeChatVisualDocument({
        html,
        channel: newNativeChatVisualChannel(),
        theme: { colorScheme: mode, tokens: {} }
      }),
    [html, mode]
  )
  return (
    <WebView
      originWhitelist={['about:*']}
      source={{ html: document }}
      // Only the document itself loads; links stay put rather than navigating the viewer away.
      onShouldStartLoadWithRequest={(request) => request.url.startsWith('about:')}
      setSupportMultipleWindows={false}
      style={{ flex: 1, backgroundColor: 'transparent' }}
    />
  )
}
