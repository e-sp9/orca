// Web twin of PodVisualFrame: a sandboxed iframe (scripts, no same-origin) around the same shell.
import { createElement, useMemo } from 'react'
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
  return createElement('iframe', {
    title: 'HTML資料',
    sandbox: 'allow-scripts',
    srcDoc: document,
    style: { flex: 1, width: '100%', height: '100%', border: 0, background: 'transparent' }
  })
}
