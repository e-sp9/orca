// A paragraph's spans in PodChat's type: bold, italic, strike, inline code, links (web links open
// on tap; item and file links show their words as quiet chips) and a streaming reply's caret.
import type { ReactNode } from 'react'
import { Linking, Text } from 'react-native'
import type { PodMdSpan } from '../core/pod-markdown-model'
import type { PodMarkdownMetrics, PodMarkdownStyles } from './pod-markdown-styles'

export type Draw = {
  styles: PodMarkdownStyles
  metrics: PodMarkdownMetrics
  /** Paragraph text can be selected and copied (a bubble's, not a card's). */
  selectable: boolean
  /** Web links open on tap; inside a pressable row they are words only. */
  interactive: boolean
  /** Text colour for the blocks inside a quote. */
  muted: boolean
  /** Inline code's size, when the text around it is not the tone's own size. */
  codeSize?: number
}

/** Opens only what podLinkTarget called `web` (http, https, mailto). */
function openWeb(url: string): void {
  void Linking.openURL(url).catch(() => undefined)
}

export function drawSpans(spans: readonly PodMdSpan[], draw: Draw): ReactNode[] {
  const { styles } = draw
  return spans.map((span, index) => {
    switch (span.type) {
      case 'text':
        return span.value
      case 'strong':
        return (
          <Text key={index} style={styles.strong}>
            {drawSpans(span.children, draw)}
          </Text>
        )
      case 'em':
        return (
          <Text key={index} style={styles.em}>
            {drawSpans(span.children, draw)}
          </Text>
        )
      case 'del':
        return (
          <Text key={index} style={styles.del}>
            {drawSpans(span.children, draw)}
          </Text>
        )
      case 'code':
        return (
          <Text
            key={index}
            style={[styles.inlineCode, draw.codeSize ? { fontSize: draw.codeSize } : null]}
          >
            {span.value}
          </Text>
        )
      case 'caret':
        return (
          <Text key={index} style={styles.caret}>
            {' ▍'}
          </Text>
        )
      case 'link': {
        const words = drawSpans(span.children, draw)
        const { target } = span
        if (target.kind === 'web') {
          return (
            <Text
              key={index}
              style={styles.link}
              accessibilityRole={draw.interactive ? 'link' : undefined}
              onPress={draw.interactive ? () => openWeb(target.url) : undefined}
            >
              {words}
            </Text>
          )
        }
        if (target.kind === 'item' || target.kind === 'file') {
          return (
            <Text key={index} style={target.kind === 'item' ? styles.itemChip : styles.fileChip}>
              {words}
            </Text>
          )
        }
        return <Text key={index}>{words}</Text>
      }
    }
  })
}
