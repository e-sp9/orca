import { mediaJa } from '../locales/pod-media-ja'
import { createElement, useMemo } from 'react'
import { newNativeChatVisualChannel } from '../../../../src/shared/native-chat/visuals/native-chat-visual-shell'
import { podVisualDocument } from '../core/pod-visual-navigation'
import type { PodDocumentProps } from './PodVisualFrame'

export function PodVisualDocument({ read, mode, onFailed }: PodDocumentProps) {
  const document = useMemo(
    () => podVisualDocument(read, mode, newNativeChatVisualChannel(), newNativeChatVisualChannel()),
    [read, mode]
  )
  return createElement('iframe', {
    title: mediaJa.documentName,
    sandbox: 'allow-scripts',
    referrerPolicy: 'no-referrer',
    srcDoc: document,
    onError: onFailed,
    style: { flex: 1, width: '100%', height: '100%', border: 0, background: 'transparent' }
  })
}
