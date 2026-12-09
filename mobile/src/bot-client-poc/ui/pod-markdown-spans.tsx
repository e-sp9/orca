// A paragraph's spans in PodChat's type: bold, italic, strike, inline code, links (web links open
// on tap, behind a small mark of their kind; item and file links show their words as quiet chips)
// and a streaming reply's caret.
import type { ReactNode } from 'react'
import { Linking, Text } from 'react-native'
import { podLinkIcon, type PodLinkIcon } from '../core/pod-markdown-link'
import type { PodMdSpan } from '../core/pod-markdown-model'
import { MailLinkIcon, WebLinkIcon } from './PodIcons'
import { PodInlineMark } from './PodInlineMark'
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
  /** The link mark's glyph and tile colours. */
  linkMark: { color: string; tile: string }
  /** The paragraph draws its one link's mark beside the text, so the spans draw none inside it. */
  markBeside?: boolean
}

export const POD_LINK_MARK_SIZE = 15

/** The mark of a link that opens: drawn here from the link's kind, never fetched. */
export function PodLinkMark({ kind, draw }: { kind: PodLinkIcon; draw: Draw }) {
  const Icon = kind === 'mail' ? MailLinkIcon : WebLinkIcon
  return <Icon color={draw.linkMark.color} tile={draw.linkMark.tile} size={POD_LINK_MARK_SIZE} />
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
          // Only a link that opens here carries a mark. Inside a sentence it sits in the text's
          // flow; a link on a line of its own has it beside the text (PodMarkdown).
          const icon = draw.interactive && !draw.markBeside ? podLinkIcon(target.url) : null
          return (
            <Text
              key={index}
              accessibilityRole={draw.interactive ? 'link' : undefined}
              onPress={draw.interactive ? () => openWeb(target.url) : undefined}
            >
              {icon ? (
                <PodInlineMark size={POD_LINK_MARK_SIZE} gap={4}>
                  <PodLinkMark kind={icon} draw={draw} />
                </PodInlineMark>
              ) : null}
              <Text style={styles.link}>{words}</Text>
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
