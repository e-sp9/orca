// A paragraph's spans in PodChat's type: bold, italic, strike, inline code, links (web links open
// on tap, behind a small mark of their kind; item and file links show their words as quiet chips)
// and a streaming reply's caret.
import type { ReactNode } from 'react'
import { Linking, Text } from 'react-native'
import type { PodLinkIcon } from '../core/pod-markdown-link'
import type { PodMdSpan } from '../core/pod-markdown-model'
import { openPodMedia, type MediaActions } from './PodMediaCards'
import { MailLinkIcon, WebLinkIcon } from './PodIcons'
import { podMarkdownLinkKey } from './pod-markdown-link-key'
import type { PodMarkdownMetrics, PodMarkdownStyles } from './pod-markdown-styles'

export type Draw = {
  styles: PodMarkdownStyles
  metrics: PodMarkdownMetrics
  /** Paragraph text can be selected and copied (a bubble's, not a card's). */
  selectable: boolean
  /** Web links open on tap; inside a pressable row they are words only. */
  interactive: boolean
  media?: boolean
  actions?: MediaActions | null
  /** Text colour for the blocks inside a quote. */
  muted: boolean
  /** Inline code's size, when the text around it is not the tone's own size. */
  codeSize?: number
  /** The link mark's glyph and tile colours. */
  linkMark: { color: string; tile: string }
}

export const POD_LINK_MARK_SIZE = 15

/** The mark of a link that opens: drawn here from the link's kind, never fetched. */
export function PodLinkMark({ kind, draw }: { kind: PodLinkIcon; draw: Draw }) {
  const Icon = kind === 'mail' ? MailLinkIcon : WebLinkIcon
  return <Icon color={draw.linkMark.color} tile={draw.linkMark.tile} size={POD_LINK_MARK_SIZE} />
}

/** Opens only what podLinkTarget called `web` (http, https, mailto). */
export function openPodWebLink(url: string): void {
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
          const open = draw.interactive ? () => openPodWebLink(target.url) : undefined
          return (
            <Text
              key={index}
              accessibilityRole={open ? 'link' : undefined}
              onPress={open}
              {...(open && podMarkdownLinkKey(open))}
              style={styles.link}
            >
              {words}
            </Text>
          )
        }
        const media = target.kind === 'file' && target.media
        const { actions } = draw
        if (media && actions && draw.interactive) {
          return (
            <Text
              key={index}
              accessibilityRole="link"
              style={styles.fileChip}
              onPress={(event) => openPodMedia(actions, media, event)}
              {...podMarkdownLinkKey((link) => link.click())}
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
