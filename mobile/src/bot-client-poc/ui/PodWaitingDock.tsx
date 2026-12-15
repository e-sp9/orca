import { useLayoutEffect, useRef, useState } from 'react'
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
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
import { ChevronRightIcon } from './PodMenuIcons'
import { Diamond, Wing } from './PodVector'
import { POD_CHAT_MAX_WIDTH, POD_MIN_TAP_TARGET, usePodTheme } from './pod-theme'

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

export function PodWaitingDock({
  messages,
  handlers,
  maxHeight,
  onHeight,
  searchId,
  searchQuery,
  searchStep
}: {
  messages: readonly PodMessage[]
  handlers: PodMessageHandlers
  maxHeight: number
  onHeight: (height: number) => void
  searchId: string | null
  searchQuery: string
  searchStep: number
}) {
  const theme = usePodTheme()
  const [chosen, setChosen] = useState<string | null>(null)
  const hit = messages.find((message) => message.id === searchId)?.id
  useLayoutEffect(() => {
    if (hit) {
      setChosen(hit)
    }
  }, [hit, searchQuery, searchStep])
  const index = Math.max(
    0,
    messages.findIndex((message) => message.id === chosen)
  )
  const multiple = messages.length > 1
  const arrow = (by: -1 | 1) => (
    <Pressable
      testID={by === -1 ? 'pod-previous-prompt' : 'pod-next-prompt'}
      accessibilityRole="button"
      accessibilityLabel={by === -1 ? chatJa.previousQuestion : chatJa.nextQuestion}
      onPress={() => setChosen(messages[(index + by + messages.length) % messages.length].id)}
      style={styles.arrow}
    >
      <View style={by === -1 ? styles.previous : undefined}>
        <ChevronRightIcon color={theme.accent} size={18} />
      </View>
    </Pressable>
  )
  return (
    <View
      testID="pod-waiting-dock"
      onLayout={(event) => onHeight(event.nativeEvent.layout.height)}
      style={styles.column}
    >
      <View style={[styles.surface, { maxHeight, backgroundColor: theme.accentSoft }]}>
        <View style={styles.header}>
          <Diamond color={theme.accent} />
          <Text
            accessibilityRole="header"
            accessibilityLiveRegion="polite"
            style={{ fontWeight: '700', fontSize: 13, color: theme.accent }}
          >
            {chatJa.needsYou}
          </Text>
          <View style={{ flex: 1 }} />
          {multiple ? (
            <>
              {arrow(-1)}
              <Text accessibilityLiveRegion="polite" style={{ color: theme.accent, fontSize: 13 }}>
                {index + 1} / {messages.length}
              </Text>
              {arrow(1)}
            </>
          ) : (
            <Wing width={36} color={theme.accent} />
          )}
        </View>
        <PodMediaContext.Provider value={handlers}>
          {messages.map((message, i) => (
            <WaitingCard
              key={message.id}
              message={message}
              handlers={handlers}
              visible={i === index}
            />
          ))}
        </PodMediaContext.Provider>
        {hit && hit === messages[index]?.id ? (
          <View
            pointerEvents="none"
            testID={`pod-search-hit-${hit}`}
            style={[StyleSheet.absoluteFill, styles.match, { borderColor: theme.accent }]}
          />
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
  match: { borderRadius: 14, borderWidth: 2 },
  arrow: {
    minWidth: POD_MIN_TAP_TARGET,
    minHeight: POD_MIN_TAP_TARGET,
    alignItems: 'center',
    justifyContent: 'center'
  },
  previous: { transform: [{ rotate: '180deg' }] },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    minHeight: 36
  }
})
