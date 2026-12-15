import { chatJa } from '../locales/pod-chat-ja'
import { useEffect, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import type { PodMessage } from '../core/pod-chat-model'
import { PodMessageView, type PodMessageHandlers } from './PodMessageViews'
import { PodMediaContext } from './PodMediaCards'
import { Diamond, Wing } from './PodVector'
import { POD_CHAT_MAX_WIDTH, usePodTheme } from './pod-theme'

export function PodWaitingDock({
  messages,
  handlers,
  maxHeight,
  onHeight,
  searchId
}: {
  messages: readonly PodMessage[]
  handlers: PodMessageHandlers
  maxHeight: number
  onHeight: (height: number) => void
  searchId: string | null
}) {
  const theme = usePodTheme()
  const [chosen, setChosen] = useState<string | null>(null)
  useEffect(() => {
    if (searchId) {
      setChosen(searchId)
    }
  }, [searchId])
  const index = Math.max(
    0,
    messages.findIndex((message) => message.id === chosen)
  )
  const multiple = messages.length > 1
  const label = (
    <>
      <Diamond color={theme.accent} />
      <Text
        accessibilityLiveRegion="polite"
        style={{ fontWeight: '700', fontSize: 13, color: theme.accent }}
      >
        {chatJa.needsYou}
        {multiple ? `   ${index + 1} / ${messages.length}  ›` : ''}
      </Text>
      <View style={{ flex: 1 }} />
      <Wing width={36} color={theme.accent} />
    </>
  )
  return (
    <View
      testID="pod-waiting-dock"
      onLayout={(event) => onHeight(event.nativeEvent.layout.height)}
      style={styles.column}
    >
      <View style={[styles.surface, { maxHeight, backgroundColor: theme.accentSoft }]}>
        {multiple ? (
          <Pressable
            testID="pod-next-prompt"
            accessibilityRole="button"
            accessibilityHint={chatJa.nextQuestion}
            onPress={() => setChosen(messages[(index + 1) % messages.length].id)}
            style={[styles.header, { minHeight: 48 }]}
          >
            {label}
          </Pressable>
        ) : (
          <View accessibilityRole="header" style={styles.header}>
            {label}
          </View>
        )}
        <PodMediaContext.Provider value={handlers}>
          {/* Keep a draft and its scroll position when switching questions. */}
          {messages.map((message, i) => (
            <ScrollView
              key={message.id}
              keyboardShouldPersistTaps="handled"
              nestedScrollEnabled
              style={{ flexGrow: 0, display: i === index ? 'flex' : 'none' }}
              contentContainerStyle={{ paddingBottom: 10 }}
            >
              <PodMessageView message={message} handlers={handlers} />
            </ScrollView>
          ))}
        </PodMediaContext.Provider>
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
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    minHeight: 36
  }
})
