import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import {
  Keyboard,
  Platform,
  ScrollView,
  StyleSheet,
  View,
  type ScrollViewInstance
} from 'react-native'
import type { PodMessage } from '../core/pod-chat-model'
import { podDistanceFromEnd, POD_SCROLL_ROUNDING } from '../core/pod-chat-scroll'
import { chatJa } from '../locales/pod-chat-ja'
import { PodFade, podFadeStops } from './PodFade'
import { PodMessageView, type PodMessageHandlers } from './PodMessageViews'
import { PodImageViewportContext, usePodImageViewport } from './use-pod-image-viewport'
import { PodMediaContext } from './PodMediaCards'
import { PodNeedsHeader, PodNeedsRow } from './PodNeedsRow'
import { podFocus, type PodView } from './PodOverlay'
import { needsJa } from '../locales/pod-needs-ja'
import { podPromptPreview } from '../core/pod-prompt-preview'
import { POD_CHAT_MAX_WIDTH, usePodTheme } from './pod-theme'

const fade = podFadeStops(0, 32)

function WaitingCard({
  message,
  handlers,
  visible
}: {
  message: PodMessage
  handlers: PodMessageHandlers
  visible: boolean
}) {
  const theme = usePodTheme()
  const scroll = useRef<ScrollViewInstance>(null)
  const images = usePodImageViewport(scroll, 0, 0, visible)
  const metrics = useRef({ contentHeight: 0, viewportHeight: 0, offsetY: 0 })
  const [more, setMore] = useState(false)
  const measure = (change: Partial<typeof metrics.current>) => {
    const current = Object.assign(metrics.current, change)
    images.viewport.move(current)
    setMore(current.viewportHeight > 0 && podDistanceFromEnd(current) > POD_SCROLL_ROUNDING)
  }
  return (
    <View style={{ flexShrink: 1, display: visible ? 'flex' : 'none' }}>
      <ScrollView
        ref={scroll}
        keyboardShouldPersistTaps="handled"
        nestedScrollEnabled
        persistentScrollbar
        style={{ flexGrow: 0 }}
        contentContainerStyle={{ paddingBottom: 10 }}
        onLayout={({ nativeEvent }) => measure({ viewportHeight: nativeEvent.layout.height })}
        onContentSizeChange={(_, contentHeight) => {
          images.layout()
          measure({ contentHeight })
        }}
        scrollEventThrottle={32}
        onScroll={({ nativeEvent }) => measure({ offsetY: nativeEvent.contentOffset.y })}
      >
        <PodImageViewportContext.Provider value={images}>
          <PodMessageView message={message} handlers={handlers} />
        </PodImageViewportContext.Provider>
      </ScrollView>
      {visible && more ? (
        <PodFade id="pod-fade-waiting" color={theme.accentSoft} stops={fade} edge="bottom" />
      ) : null}
    </View>
  )
}

type WaitingProps = {
  messages: readonly PodMessage[]
  handlers: PodMessageHandlers
  searchId: string | null
  searchQuery: string
  searchStep: number
}
export type PodElsewhereLink = { count: number; preview: string; onPress: () => void }

function WaitingCards({ messages, handlers, searchId, searchQuery, searchStep }: WaitingProps) {
  const theme = usePodTheme()
  const [chosen, setChosen] = useState<string | null>(null)
  const [folded, setFolded] = useState(false)
  const pendingToggleFocus = useRef(false)
  const focusToggle = useCallback((node: PodView | null) => {
    if (node && pendingToggleFocus.current) {
      pendingToggleFocus.current = false
      podFocus(node)
    }
  }, [])
  const toggleButtonRef = Platform.OS === 'web' ? focusToggle : undefined
  const toggleFolded = (next: boolean) => {
    if (next) {
      Keyboard.dismiss()
    }
    pendingToggleFocus.current = Platform.OS === 'web'
    setFolded(next)
  }
  const hit = messages.find((m) => m.id === searchId)?.id
  const seen = useRef(new Set(messages.map((m) => m.id)))
  const lastProblem = useRef(0)
  useLayoutEffect(() => {
    const incoming = messages.filter((m) => !seen.current.has(m.id))
    seen.current = new Set(messages.map((m) => m.id))
    if (folded && incoming.length) {
      setChosen(incoming.at(-1)!.id)
    }
    for (const { id } of messages) {
      const answer = handlers.answers?.get(id)
      if (
        (answer?.phase === 'unknown' || answer?.phase === 'rejected') &&
        answer.settledSeq &&
        answer.settledSeq > lastProblem.current
      ) {
        lastProblem.current = answer.settledSeq
        setChosen(id)
        setFolded(false)
      }
    }
  }, [folded, messages, handlers.answers])
  useLayoutEffect(() => {
    if (hit) {
      setChosen(hit)
      setFolded(false)
    }
  }, [hit, searchQuery, searchStep])
  const index = Math.max(
    0,
    messages.findIndex((m) => m.id === chosen)
  )
  return (
    <View style={{ flexShrink: 1 }}>
      {folded ? (
        <PodNeedsRow
          label={chatJa.needsYou}
          count={messages.length}
          preview={podPromptPreview(messages[index])}
          action={needsJa.unfold}
          direction="up"
          testID="pod-waiting-toggle"
          buttonRef={toggleButtonRef}
          onPress={() => toggleFolded(false)}
        />
      ) : (
        <PodNeedsHeader
          count={messages.length}
          index={index}
          onPick={(i) => setChosen(messages[i].id)}
          foldButtonRef={toggleButtonRef}
          onFold={() => toggleFolded(true)}
        />
      )}
      <PodMediaContext.Provider value={handlers}>
        {messages.map((message, i) => (
          <WaitingCard
            key={message.id}
            message={message}
            handlers={handlers}
            visible={!folded && i === index}
          />
        ))}
      </PodMediaContext.Provider>
      {!folded && hit && hit === messages[index]?.id ? (
        <View
          pointerEvents="none"
          testID={`pod-search-hit-${hit}`}
          style={[StyleSheet.absoluteFill, styles.match, { borderColor: theme.accent }]}
        />
      ) : null}
    </View>
  )
}

export function PodWaitingDock({
  elsewhere,
  maxHeight,
  onHeight,
  ...props
}: WaitingProps & {
  elsewhere?: PodElsewhereLink
  maxHeight: number
  onHeight: (height: number) => void
}) {
  const theme = usePodTheme()
  const hasCards = props.messages.length > 0
  return (
    <View
      testID="pod-waiting-dock"
      onLayout={(event) => onHeight(event.nativeEvent.layout.height)}
      style={styles.column}
    >
      <View style={[styles.surface, { maxHeight, backgroundColor: theme.accentSoft }]}>
        {hasCards ? <WaitingCards {...props} /> : null}
        {elsewhere ? (
          <View
            style={
              hasCards
                ? { borderTopColor: theme.border, borderTopWidth: StyleSheet.hairlineWidth }
                : undefined
            }
          >
            <PodNeedsRow
              {...elsewhere}
              label={needsJa.elsewhere}
              direction="right"
              action={needsJa.check}
              testID="pod-needs-elsewhere"
            />
          </View>
        ) : null}
      </View>
    </View>
  )
}
const styles = StyleSheet.create({
  column: {
    width: '100%',
    maxWidth: POD_CHAT_MAX_WIDTH + 24,
    alignSelf: 'center',
    paddingHorizontal: 12,
    paddingBottom: 10
  },
  surface: { borderRadius: 14, overflow: 'hidden' },
  match: { borderRadius: 14, borderWidth: 2 }
})
