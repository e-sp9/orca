// One conversation: a floating back circle and bot pill (tap to switch chats) over the messages, and
// the composer at the bottom. Messages fade out under both instead of colliding with them, and the
// composer rides up with the soft keyboard. Cards waiting on the owner stay where they were asked; a
// chip under the header leads back to any that scrolled out of sight.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance
} from 'react-native'
import type {
  PodBot,
  PodGlyph,
  PodImageDraft,
  PodThread,
  PodTranscript
} from '../core/pod-chat-model'
import { podTimeline } from '../core/pod-timeline'
import {
  podJumpOffset,
  podWaitingAbove,
  podWaitingIds,
  type PodRowBox
} from '../core/pod-waiting-jump'
import { PodBotGlyph } from './PodBotGlyph'
import { PodDemoTag } from './PodDemoTag'
import { PodFade } from './PodFade'
import { PodComposer, type PodFailedSend } from './PodComposer'
import { BackIcon, ChevronDownIcon, MoreIcon } from './PodIcons'
import { PodTimelineView, PodTypingBubble, type PodMessageHandlers } from './PodMessageViews'
import {
  POD_CHAT_MAX_WIDTH,
  POD_TOUCH,
  podFloatShadow,
  usePodTheme,
  type PodTheme
} from './pod-theme'
import { usePodKeyboardHeight } from './use-pod-keyboard'
import { PodWaitingChip } from './PodWaitingChip'

export type PodChatPaneProps = {
  bot: PodBot | null
  glyphOf: (bot: PodBot) => PodGlyph
  thread: PodThread | null
  transcript: PodTranscript | null
  error: string | null
  wide: boolean
  now: number
  topInset: number
  bottomInset: number
  draftText: string
  draftImages: readonly PodImageDraft[]
  sending: boolean
  /** A message that failed while a newer draft was being written. */
  failed: PodFailedSend | null
  /** Running on the in-memory host: the header carries the DEMO tag. */
  demo: boolean
  onDraftText: (text: string) => void
  onRemoveImage: (id: string) => void
  onSend: () => void
  onAttach: () => void
  onMic: () => void
  onBack: () => void
  onOpenThreads: () => void
  onOpenMenu: () => void
  handlers: PodMessageHandlers
}

const HEADER_ROW = POD_TOUCH
/** Within this distance of the end, new rows keep the chat pinned to the bottom. */
const STICK_TO_END = 120

export function PodChatPane(props: PodChatPaneProps) {
  const theme = usePodTheme()
  const styles = useMemo(() => createStyles(theme), [theme])
  const scroll = useRef<ScrollViewInstance | null>(null)
  const nearEnd = useRef(true)
  const keyboard = usePodKeyboardHeight()
  const composerFocused = useRef(false)
  const [dockHeight, setDockHeight] = useState(72)
  const messages = useMemo(() => props.transcript?.messages ?? [], [props.transcript])
  const entries = useMemo(() => podTimeline(messages, props.now), [messages, props.now])
  const waiting = useMemo(() => podWaitingIds(messages), [messages])
  const last = messages.at(-1)
  const showTyping =
    props.transcript?.replying === true && !(last?.kind === 'text' && last.streaming)
  const chatId = props.transcript?.chatId
  const headerTop = props.topInset + 8
  // Content under the header and its fade can't be read: a card counts as seen below this line.
  const coveredTop = headerTop + HEADER_ROW + 10

  const boxes = useRef(new Map<string, PodRowBox>())
  const scrollY = useRef(0)
  const [above, setAbove] = useState<readonly string[]>([])
  const measureAbove = useCallback(() => {
    const next = podWaitingAbove(waiting, boxes.current, scrollY.current + coveredTop)
    setAbove((previous) =>
      previous.length === next.length && previous.every((id, index) => id === next[index])
        ? previous
        : next
    )
  }, [waiting, coveredTop])
  useEffect(measureAbove, [measureAbove])

  // A newly opened chat starts at its end. The keyboard keeps the latest rows in view only for the
  // composer: typing into an older card's field must not throw that card off screen.
  useEffect(() => {
    nearEnd.current = true
    boxes.current = new Map()
    scrollY.current = 0
  }, [chatId])
  useEffect(() => {
    if (keyboard > 0 && composerFocused.current) {
      scroll.current?.scrollToEnd({ animated: true })
    }
  }, [keyboard])

  const jumpToWaiting = () => {
    const box = above[0] ? boxes.current.get(above[0]) : undefined
    if (box) {
      nearEnd.current = false
      scroll.current?.scrollTo({ y: podJumpOffset(box, coveredTop), animated: true })
    }
  }

  if (!props.bot) {
    return (
      <View style={[styles.pane, styles.empty]}>
        <Text style={styles.emptyText}>Bot を選ぶと会話が開きます</Text>
      </View>
    )
  }

  // Android (edge to edge) reports the keyboard without the navigation bar strip under it; iOS
  // counts the home indicator in.
  const keyboardLift =
    keyboard > 0 ? keyboard + (Platform.OS === 'android' ? props.bottomInset : 0) : 0
  const dockBottom = keyboardLift > 0 ? keyboardLift + 8 : props.bottomInset + 10
  const homeThread = props.thread?.home ?? true
  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent
    nearEnd.current =
      contentSize.height - (contentOffset.y + layoutMeasurement.height) < STICK_TO_END
    scrollY.current = contentOffset.y
    measureAbove()
  }

  return (
    <View style={styles.pane} testID="pod-chat-pane">
      <ScrollView
        ref={scroll}
        style={styles.messages}
        contentContainerStyle={[
          styles.messagesContent,
          { paddingTop: headerTop + HEADER_ROW + 18, paddingBottom: dockHeight + 14 }
        ]}
        onScroll={onScroll}
        scrollEventThrottle={64}
        onContentSizeChange={() => {
          if (nearEnd.current) {
            scroll.current?.scrollToEnd({ animated: false })
          }
        }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
      >
        {props.error ? <Text style={styles.notice}>{props.error}</Text> : null}
        {!props.transcript && !props.error ? (
          <Text style={styles.notice}>会話を読み込み中…</Text>
        ) : null}
        {props.transcript && messages.length === 0 ? (
          <View style={styles.hello} testID="pod-chat-empty">
            <PodBotGlyph glyph={props.glyphOf(props.bot)} size={56} ringColor={theme.bg} />
            <Text numberOfLines={2} style={styles.helloName}>
              {props.bot.name}
            </Text>
            <Text style={styles.helloText}>話しかけると、ここで会話が始まります</Text>
          </View>
        ) : null}
        <PodTimelineView
          entries={entries}
          handlers={props.handlers}
          onMessageLayout={(id, top, height) => {
            boxes.current.set(id, { top, height })
            measureAbove()
          }}
        />
        {showTyping ? (
          <View style={styles.typingGap}>
            <PodTypingBubble />
          </View>
        ) : null}
      </ScrollView>

      <PodFade color={theme.bg} edge="top" solid={headerTop + HEADER_ROW + 2} fade={16} />
      <PodWaitingChip
        count={above.length}
        top={headerTop + HEADER_ROW + 10}
        onPress={jumpToWaiting}
      />
      <View style={[styles.header, { top: headerTop }]} pointerEvents="box-none">
        <View style={styles.headerLeft} pointerEvents="box-none">
          {props.wide ? null : (
            <Pressable
              testID="pod-back"
              accessibilityRole="button"
              accessibilityLabel="一覧に戻る"
              onPress={props.onBack}
              style={[styles.circle, podFloatShadow(theme)]}
            >
              <BackIcon color={theme.ink} />
            </Pressable>
          )}
          <Pressable
            testID="pod-bot-pill"
            accessibilityRole="button"
            accessibilityLabel={`${props.bot.name} のチャットを切り替える`}
            onPress={props.onOpenThreads}
            style={[styles.botPill, podFloatShadow(theme)]}
          >
            <PodBotGlyph glyph={props.glyphOf(props.bot)} size={28} ringColor={theme.floating} />
            <View style={styles.botPillText}>
              <Text numberOfLines={1} style={styles.botPillName}>
                {props.bot.name}
              </Text>
              {homeThread ? null : (
                <Text numberOfLines={1} style={styles.botPillThread}>
                  {props.thread?.title}
                </Text>
              )}
            </View>
            <View style={styles.chevron}>
              <ChevronDownIcon color={theme.ink3} />
            </View>
          </Pressable>
        </View>
        <View style={styles.headerRight} pointerEvents="box-none">
          {props.demo ? <PodDemoTag floating /> : null}
          <Pressable
            testID="pod-chat-menu"
            accessibilityRole="button"
            accessibilityLabel="メニュー"
            onPress={props.onOpenMenu}
            style={[styles.circle, podFloatShadow(theme)]}
          >
            <MoreIcon color={theme.ink} />
          </Pressable>
        </View>
      </View>

      <PodFade color={theme.bg} edge="bottom" solid={dockHeight - 8} fade={22} />
      <View
        style={[styles.dock, { paddingBottom: dockBottom }]}
        onLayout={(event) => setDockHeight(event.nativeEvent.layout.height)}
      >
        <PodComposer
          botName={props.bot.name}
          draftText={props.draftText}
          draftImages={props.draftImages}
          sending={props.sending}
          failed={props.failed}
          onFocus={() => {
            composerFocused.current = true
            if (keyboard > 0) {
              scroll.current?.scrollToEnd({ animated: true })
            }
          }}
          onBlur={() => {
            composerFocused.current = false
          }}
          onDraftText={props.onDraftText}
          onRemoveImage={props.onRemoveImage}
          onSend={props.onSend}
          onAttach={props.onAttach}
          onMic={props.onMic}
        />
      </View>
    </View>
  )
}

function createStyles(theme: PodTheme) {
  return StyleSheet.create({
    pane: { flex: 1, backgroundColor: theme.bg },
    empty: { alignItems: 'center', justifyContent: 'center', padding: 24 },
    emptyText: { color: theme.ink3, fontSize: 14 },
    messages: { flex: 1 },
    messagesContent: {
      paddingHorizontal: 16,
      width: '100%',
      maxWidth: POD_CHAT_MAX_WIDTH,
      alignSelf: 'center'
    },
    notice: { color: theme.ink3, fontSize: 13, textAlign: 'center', paddingVertical: 10 },
    hello: { alignItems: 'center', paddingTop: 72, paddingHorizontal: 24, gap: 8 },
    helloName: {
      color: theme.ink,
      fontSize: 18,
      fontWeight: '600',
      textAlign: 'center',
      marginTop: 6
    },
    helloText: { color: theme.ink3, fontSize: 13.5, textAlign: 'center' },
    typingGap: { marginTop: 4 },
    header: {
      position: 'absolute',
      left: 12,
      right: 12,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8
    },
    headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
    headerRight: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 0 },
    circle: {
      width: HEADER_ROW,
      height: HEADER_ROW,
      borderRadius: HEADER_ROW / 2,
      alignItems: 'center',
      justifyContent: 'center'
    },
    botPill: {
      height: HEADER_ROW,
      flexShrink: 1,
      minWidth: 0,
      borderRadius: HEADER_ROW / 2,
      paddingLeft: 8,
      paddingRight: 12,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 9
    },
    botPillText: { flexShrink: 1, minWidth: 0 },
    chevron: { flexShrink: 0 },
    botPillName: { fontSize: 16, fontWeight: '600', color: theme.ink, letterSpacing: -0.2 },
    botPillThread: { fontSize: 11, color: theme.ink3, marginTop: -1 },
    dock: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingTop: 8 }
  })
}
