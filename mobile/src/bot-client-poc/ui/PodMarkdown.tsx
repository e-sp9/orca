import { chatJa } from '../locales/pod-chat-ja'
import { podBlockMedia } from '../core/pod-media'
import { PodMediaContext, PodMediaCards } from './PodMediaCards'
import { useContext, useMemo, type ReactNode } from 'react'
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type StyleProp,
  type TextStyle
} from 'react-native'
import { podParseMarkdown } from '../core/pod-markdown'
import {
  podCloseStreamingTail,
  podInlineSpans,
  podNumberColumn,
  podStandaloneLink,
  podWithCaret
} from '../core/pod-markdown-layout'
import { podLinkIcon } from '../core/pod-markdown-link'
import type { PodMdBlock, PodMdListItem } from '../core/pod-markdown-model'
import {
  POD_MARKDOWN_METRICS,
  usePodMarkdownStyles,
  type PodMarkdownMetrics,
  type PodMarkdownTone
} from './pod-markdown-styles'
import { drawSpans, openPodWebLink, PodLinkMark, type Draw } from './pod-markdown-spans'
import { podMarkdownLinkKey } from './pod-markdown-link-key'
import { CheckIcon } from './PodIcons'
import { MdCode, MdTable } from './PodMarkdownBoxes'
import { usePodTheme } from './pod-theme'

/** Space above a block, from what came before it. */
function gapBefore(previous: PodMdBlock | undefined, block: PodMdBlock, m: PodMarkdownMetrics) {
  if (!previous) {
    return 0
  }
  if (block.type === 'heading') {
    return m.headingTop
  }
  if (previous.type === 'heading') {
    return m.headingBottom
  }
  const boxed = (each: PodMdBlock) =>
    each.type === 'code' || each.type === 'table' || each.type === 'quote' || each.type === 'rule'
  return boxed(block) || boxed(previous) ? m.blockGap : m.paragraphGap
}

function textStyle(draw: Draw, block: PodMdBlock): StyleProp<TextStyle> {
  const { styles } = draw
  if (block.type === 'heading') {
    return [styles.h1, styles.h2, styles.h3, styles.h4][Math.min(block.level, 4) - 1]
  }
  return draw.muted ? [styles.text, styles.quoteText] : styles.text
}

function drawBlocks(blocks: readonly PodMdBlock[], draw: Draw, depth: number): ReactNode[] {
  const mediaCounts = new Map<string, number>()
  return blocks.map((block, index) => {
    const top = { marginTop: gapBefore(blocks[index - 1], block, draw.metrics) }
    if (draw.interactive && draw.media && block.type !== 'list' && block.type !== 'quote') {
      const items = podBlockMedia(block)
      const html =
        block.type === 'code' && /^html?$/i.test(block.lang ?? '') ? block.value : undefined
      if (items.length || html) {
        const identity = items[0]?.path ?? 'html'
        const occurrence = mediaCounts.get(identity) ?? 0
        mediaCounts.set(identity, occurrence + 1)
        const onlyMedia =
          block.type === 'paragraph' &&
          block.spans.every(
            (span) =>
              (span.type === 'link' &&
                span.target.kind === 'file' &&
                span.target.media &&
                span.children[0]?.type !== 'code') ||
              (span.type === 'text' && !span.value.trim())
          )
        return (
          <View key={`${identity}:${occurrence}`} style={[top, { gap: 8 }]}>
            {!onlyMedia ? drawBlocks([block], { ...draw, media: false }, depth) : null}
            <PodMediaCards items={items} html={html} />
          </View>
        )
      }
    }
    switch (block.type) {
      case 'paragraph':
      case 'heading': {
        const lone =
          block.type === 'paragraph' && draw.interactive ? podStandaloneLink(block.spans) : null
        const url = lone?.target.kind === 'web' ? lone.target.url : null
        if (url) {
          const mark = podLinkIcon(url)
          const open = () => openPodWebLink(url)
          // A link on a line of its own: its mark stands beside the text, never inside it.
          return (
            <Pressable
              key={index}
              accessibilityRole="link"
              style={[draw.styles.linkRow, top]}
              onPress={open}
              {...podMarkdownLinkKey(open)}
            >
              {mark ? (
                <View style={draw.styles.linkRowMark}>
                  <PodLinkMark kind={mark} draw={draw} />
                </View>
              ) : null}
              <Text
                selectable={draw.selectable}
                style={[textStyle(draw, block), draw.styles.linkRowText]}
              >
                {drawSpans(block.spans, { ...draw, interactive: false })}
              </Text>
            </Pressable>
          )
        }
        const webHeading =
          Platform.OS === 'web' && block.type === 'heading'
            ? { 'aria-level': block.level }
            : undefined
        return (
          <Text
            key={index}
            selectable={draw.selectable}
            accessibilityRole={block.type === 'heading' ? 'header' : undefined}
            {...webHeading}
            style={[textStyle(draw, block), top]}
          >
            {drawSpans(block.spans, draw)}
          </Text>
        )
      }
      case 'list':
        return <MdList key={index} list={block} draw={draw} depth={depth} style={top} />
      case 'quote':
        return (
          <View key={index} style={[draw.styles.quote, top]}>
            <View style={draw.styles.quoteBar} />
            <View style={draw.styles.quoteBody}>
              {drawBlocks(block.blocks, { ...draw, muted: true }, depth + 1)}
            </View>
          </View>
        )
      case 'code':
        return <MdCode key={index} lang={block.lang} value={block.value} draw={draw} top={top} />
      case 'table':
        return <MdTable key={index} table={block} draw={draw} top={top} />
      case 'rule':
        return <View key={index} style={[draw.styles.rule, top]} />
    }
  })
}

function ListMarker({
  list,
  item,
  index,
  draw,
  depth
}: {
  list: Extract<PodMdBlock, { type: 'list' }>
  item: PodMdListItem
  index: number
  draw: Draw
  depth: number
}) {
  const { styles, metrics } = draw
  const theme = usePodTheme()
  const { fontScale } = useWindowDimensions()
  if (item.checked !== null) {
    return (
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={item.checked ? chatJa.complete : chatJa.incomplete}
        style={styles.taskCol}
      >
        <View style={[styles.taskBox, item.checked && styles.taskBoxDone]}>
          {item.checked ? <CheckIcon color={theme.surfaceSoft} size={12} width={3} /> : null}
        </View>
      </View>
    )
  }
  if (list.ordered) {
    const widest = String(list.start + list.items.length - 1).length
    // The column grows with the phone's text size and never wraps: at 135% a fixed column sent
    // the "." of "1." to a second line.
    const column = podNumberColumn(metrics.numberWidth, widest, fontScale)
    return (
      <Text numberOfLines={1} style={[styles.number, { minWidth: column }]}>
        {`${list.start + index}.`}
      </Text>
    )
  }
  const shape =
    depth === 0 ? styles.bulletDot : depth === 1 ? styles.bulletSmall : styles.bulletDash
  return (
    <View style={styles.bulletCol}>
      <View style={shape} />
    </View>
  )
}

function MdList({
  list,
  draw,
  depth,
  style
}: {
  list: Extract<PodMdBlock, { type: 'list' }>
  draw: Draw
  depth: number
  style: { marginTop: number }
}) {
  const gap = depth === 0 ? draw.metrics.itemGap : draw.metrics.nestedItemGap
  // A nested list keeps close to the item that holds it.
  const listTop = depth === 0 ? style : { marginTop: Math.min(style.marginTop, gap) }
  return (
    <View style={listTop} accessibilityRole="list">
      {list.items.map((item, index) => (
        <View
          key={index}
          role="listitem"
          style={[draw.styles.itemRow, index > 0 && { marginTop: gap }]}
        >
          <ListMarker list={list} item={item} index={index} draw={draw} depth={depth} />
          <View style={draw.styles.itemBody}>
            {drawBlocks(item.blocks, item.checked ? { ...draw, muted: true } : draw, depth + 1)}
          </View>
        </View>
      ))}
    </View>
  )
}

/** A bot's reply (or a card's context) drawn from its Markdown. */
export function PodMarkdown({
  text,
  streaming = false,
  tone = 'bubble',
  selectable = false,
  interactive = true,
  blocks: parsed
}: {
  text: string
  streaming?: boolean
  tone?: PodMarkdownTone
  selectable?: boolean
  interactive?: boolean
  /** The text's blocks, when the caller has read them already. */
  blocks?: readonly PodMdBlock[]
}) {
  const styles = usePodMarkdownStyles(tone)
  const theme = usePodTheme()
  const blocks = useMemo(() => {
    const read = parsed ?? podParseMarkdown(streaming ? podCloseStreamingTail(text) : text)
    return streaming ? podWithCaret(read) : read
  }, [parsed, text, streaming])
  const actions = useContext(PodMediaContext)
  const draw: Draw = {
    styles,
    metrics: POD_MARKDOWN_METRICS[tone],
    selectable,
    interactive,
    media: actions !== null && !streaming,
    actions: interactive && !streaming ? actions : null,
    muted: false,
    linkMark: { color: theme.ink2, tile: theme.chipBg }
  }
  return <View style={styles.root}>{drawBlocks(blocks, draw, 0)}</View>
}

/** A card's one run of text (a question, a choice) with its Markdown marks drawn, not shown. */
export function PodMarkdownLine({
  text,
  style,
  numberOfLines
}: {
  text: string
  style: StyleProp<TextStyle>
  numberOfLines?: number
}) {
  const styles = usePodMarkdownStyles('card')
  const theme = usePodTheme()
  const spans = useMemo(() => podInlineSpans(podParseMarkdown(text)), [text])
  const size = StyleSheet.flatten(style)?.fontSize ?? POD_MARKDOWN_METRICS.card.fontSize
  const draw: Draw = {
    styles,
    metrics: POD_MARKDOWN_METRICS.card,
    selectable: false,
    interactive: false,
    muted: false,
    codeSize: size - 1.5,
    linkMark: { color: theme.ink2, tile: theme.chipBg }
  }
  return (
    <Text style={style} numberOfLines={numberOfLines}>
      {drawSpans(spans, draw)}
    </Text>
  )
}
