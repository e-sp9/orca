// The blocks that sit on their own surface in a reply: code (scrolls sideways, with a copy button
// and a soft fade at its right edge while more lies that way) and tables (ruled between rows,
// columns sized to their widest cell, scrolling sideways when they don't fit).
import { chatJa } from '../locales/pod-chat-ja'
import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Platform, Pressable, ScrollView, Text, View } from 'react-native'
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg'
import {
  podFitTableColumns,
  podScrollsFurther,
  podTableColumnWidths
} from '../core/pod-markdown-layout'
import { podSpansText, type PodMdBlock, type PodMdSpan } from '../core/pod-markdown-model'
import { podCopyText } from './pod-clipboard'
import { drawSpans, type Draw } from './pod-markdown-spans'
import { CheckIcon, CopyIcon } from './PodIcons'
import { usePodTheme } from './pod-theme'

const COPIED_MS = 1600
/** How wide the fade over a code block's right edge is. */
const CODE_FADE = 30

/** The code surface's colour rising from clear, over the right edge of a block that scrolls on. */
function CodeFade({ color, height }: { color: string; height: number }) {
  // Names the gradient; several code blocks can be on screen at once.
  const id = `pod-code-fade-${useId().replace(/[^a-zA-Z0-9]/g, '')}`
  return (
    <Svg width={CODE_FADE} height={height}>
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2="1" y2="0">
          <Stop offset={0} stopColor={color} stopOpacity={0} />
          <Stop offset={0.55} stopColor={color} stopOpacity={0.7} />
          <Stop offset={1} stopColor={color} stopOpacity={1} />
        </LinearGradient>
      </Defs>
      <Rect x={0} y={0} width={CODE_FADE} height={height} fill={`url(#${id})`} />
    </Svg>
  )
}

export function MdCode({
  lang,
  value,
  draw,
  top
}: {
  lang: string | null
  value: string
  draw: Draw
  top: { marginTop: number }
}) {
  const { styles } = draw
  const theme = usePodTheme()
  const [copied, setCopied] = useState(false)
  // The code's own width, what it holds and how far it is scrolled: the fade shows while more of
  // it lies to the right.
  const [box, setBox] = useState({ width: 0, height: 0 })
  const [content, setContent] = useState(0)
  const [offsetX, setOffsetX] = useState(0)
  const more = podScrollsFurther(box.width, content, offsetX)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const mountedRef = useRef(false)
  useLayoutEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (timer.current !== null) {
        clearTimeout(timer.current)
        timer.current = null
      }
    }
  }, [])
  const copy = () => {
    void podCopyText(value).then((done) => {
      if (!done || !mountedRef.current) {
        return
      }
      setCopied(true)
      if (timer.current !== null) {
        clearTimeout(timer.current)
      }
      timer.current = setTimeout(() => {
        timer.current = null
        setCopied(false)
      }, COPIED_MS)
    })
  }
  return (
    <View style={[styles.codeBox, top]}>
      <View style={styles.codeHead}>
        <Text numberOfLines={1} ellipsizeMode="tail" style={styles.codeLang}>
          {lang ?? ''}
        </Text>
        {draw.interactive ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={copied ? chatJa.copiedCode : chatJa.copyCode}
            hitSlop={6}
            onPress={copy}
            style={({ pressed }) => [styles.copyButton, pressed && styles.copyButtonPressed]}
          >
            {copied ? (
              <CheckIcon color={theme.ink3} size={14} width={2.2} />
            ) : (
              <CopyIcon color={theme.ink3} size={14} />
            )}
            <Text style={styles.copyText}>{copied ? chatJa.copied : chatJa.copy}</Text>
          </Pressable>
        ) : null}
      </View>
      <View
        onLayout={(event) => {
          const { width, height } = event.nativeEvent.layout
          setBox({ width: Math.floor(width), height: Math.ceil(height) })
        }}
      >
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.codeScroll}
          scrollEventThrottle={64}
          onScroll={(event) => setOffsetX(event.nativeEvent.contentOffset.x)}
          onContentSizeChange={(width) => setContent(Math.ceil(width))}
        >
          <Text selectable={draw.selectable} style={styles.codeText}>
            {value}
          </Text>
        </ScrollView>
        {more ? (
          <View pointerEvents="none" style={styles.codeFade}>
            <CodeFade color={theme.codeBg} height={box.height} />
          </View>
        ) : null}
      </View>
    </View>
  )
}

export function MdTable({
  table,
  draw,
  top
}: {
  table: Extract<PodMdBlock, { type: 'table' }>
  draw: Draw
  top: { marginTop: number }
}) {
  const { styles } = draw
  const natural = useMemo(
    () => podTableColumnWidths([table.head, ...table.rows].map((row) => row.map(podSpansText))),
    [table]
  )
  // A table that fits spreads to the reply's width; a wider one scrolls sideways.
  const [room, setRoom] = useState(0)
  const widths = useMemo(() => podFitTableColumns(natural, room), [natural, room])
  // Android installs a delegate for these roles even though it has no table-role mappings.
  const isWeb = Platform.OS === 'web'
  const row = (cells: readonly PodMdSpan[][], head: boolean, key: number) => (
    <View
      key={key}
      role={isWeb ? 'row' : undefined}
      style={[styles.tableRow, head ? styles.tableHead : null, key > 0 && styles.tableRowLine]}
    >
      {widths.map((width, column) => (
        <View
          key={column}
          role={isWeb ? (head ? 'columnheader' : 'cell') : undefined}
          style={[styles.tableCell, { width }]}
        >
          <Text
            selectable={draw.selectable}
            style={[
              styles.tableText,
              head && styles.tableHeadText,
              { textAlign: table.align[column] ?? 'left' }
            ]}
          >
            {drawSpans(cells[column] ?? [], draw)}
          </Text>
        </View>
      ))}
    </View>
  )
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={[{ flexGrow: 0 }, top]}
      onLayout={(event) => setRoom(Math.floor(event.nativeEvent.layout.width))}
    >
      <View role={isWeb ? 'table' : undefined} style={styles.table}>
        {row(table.head, true, 0)}
        {table.rows.map((cells, index) => row(cells, false, index + 1))}
      </View>
    </ScrollView>
  )
}
