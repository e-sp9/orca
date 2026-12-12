import { useMemo } from 'react'
import { Image } from 'react-native'
import { WebView } from 'react-native-webview'
import {
  POD_VISUAL_DOCUMENT_URL,
  podImageDocument,
  podVisualFrameAllows
} from '../core/pod-visual-navigation'

import type { PodViewerProps } from './PodImageViewer'

export function PodImageViewer({ uri, name, onLoad, onError }: PodViewerProps) {
  const source = useMemo(() => {
    const html = podImageDocument(uri)
    return html ? { html, baseUrl: POD_VISUAL_DOCUMENT_URL } : null
  }, [uri])
  if (!source) {
    return (
      <Image
        source={{ uri }}
        accessibilityLabel={name}
        resizeMode="contain"
        style={{ flex: 1 }}
        onLoad={onLoad}
        onError={onError}
      />
    )
  }
  return (
    <WebView
      source={source}
      originWhitelist={['*']}
      accessibilityLabel={name}
      onShouldStartLoadWithRequest={(request) => podVisualFrameAllows(request.url)}
      javaScriptEnabled={false}
      allowFileAccess={false}
      allowFileAccessFromFileURLs={false}
      allowUniversalAccessFromFileURLs={false}
      setBuiltInZoomControls
      setDisplayZoomControls={false}
      onLoad={onLoad}
      onError={onError}
      onRenderProcessGone={onError}
      onContentProcessDidTerminate={onError}
      style={{ flex: 1, backgroundColor: 'transparent' }}
    />
  )
}
