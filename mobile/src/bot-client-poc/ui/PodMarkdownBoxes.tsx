// The blocks that sit on their own surface in a reply: code (scrolls sideways, with a copy button)
// and tables (scroll sideways, columns sized to their widest cell).
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'
import { podFitTableColumns, podTableColumnWidths } from '../core/pod-markdown-layout'
import { podSpansText, type PodMdBlock, type PodMdSpan } from '../core/pod-markdown-model'
import { podCopyText } from './pod-clipboard'
import { drawSpans, type Draw } from './pod-markdown-spans'
import { CheckIcon, CopyIcon } from './PodIcons'
import { usePodTheme } from './pod-theme'

const COPIED_MS = 1600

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
            accessibilityLabel={copied ? 'コピーしました' : 'コードをコピー'}
            hitSlop={6}
            onPress={copy}
            style={({ pressed }) => [styles.copyButton, pressed && styles.copyButtonPressed]}
          >
            {copied ? (
              <CheckIcon color={theme.ink3} size={14} width={2.2} />
            ) : (
              <CopyIcon color={theme.ink3} size={14} />
            )}
            <Text style={styles.copyText}>{copied ? 'コピー済み' : 'コピー'}</Text>
          </Pressable>
        ) : null}
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.codeScroll}
      >
        <Text selectable={draw.selectable} style={styles.codeText}>
          {value}
        </Text>
      </ScrollView>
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
  const row = (cells: readonly PodMdSpan[][], head: boolean, key: number) => (
    <View
      key={key}
      style={[styles.tableRow, head ? styles.tableHead : null, key > 0 && styles.tableRowLine]}
    >
      {widths.map((width, column) => (
        <View
          key={column}
          style={[styles.tableCell, { width }, column > 0 && styles.tableCellLine]}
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
      <View style={styles.table}>
        {row(table.head, true, 0)}
        {table.rows.map((cells, index) => row(cells, false, index + 1))}
      </View>
    </ScrollView>
  )
}
