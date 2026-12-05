// One conversation: a floating back circle and white bot pill (tap to switch chats) over the
// messages, and at the bottom a separate ＋ circle beside the white-pill composer (mic / send ↑).
import { useMemo, useRef } from 'react'
import {
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type ScrollViewInstance
} from 'react-native'
import type {
  PodBot,
  PodGlyph,
  PodImageDraft,
  PodThread,
  PodTranscript
} from '../core/pod-chat-model'
import { PodBotGlyph } from './PodBotGlyph'
import { ArrowUpIcon, BackIcon, CloseIcon, MicIcon, MoreIcon, PlusIcon } from './PodIcons'
import { PodMessageView, PodTypingBubble, type PodMessageHandlers } from './PodMessageViews'
import { podFloatShadow, usePodTheme, type PodTheme } from './pod-theme'

export type PodChatPaneProps = {
  bot: PodBot | null
  glyphOf: (bot: PodBot) => PodGlyph
  thread: PodThread | null
  transcript: PodTranscript | null
  error: string | null
  wide: boolean
  topInset: number
  bottomInset: number
  draftText: string
  draftImages: readonly PodImageDraft[]
  sending: boolean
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

export function PodChatPane(props: PodChatPaneProps) {
  const theme = usePodTheme()
  const styles = useMemo(() => createStyles(theme), [theme])
  const scroll = useRef<ScrollViewInstance | null>(null)
  const canSend =
    !props.sending && (props.draftText.trim().length > 0 || props.draftImages.length > 0)
  const messages = props.transcript?.messages ?? []
  const last = messages.at(-1)
  const showTyping =
    props.transcript?.replying === true && !(last?.kind === 'text' && last.streaming)

  if (!props.bot) {
    return (
      <View style={[styles.pane, styles.empty]}>
        <Text style={styles.emptyText}>Bot を選ぶと会話が開きます</Text>
      </View>
    )
  }

  return (
    <KeyboardAvoidingView
      style={styles.pane}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      testID="pod-chat-pane"
    >
      <ScrollView
        ref={scroll}
        style={styles.messages}
        contentContainerStyle={[
          styles.messagesContent,
          { paddingTop: props.topInset + 64, paddingBottom: 96 + props.bottomInset }
        ]}
        onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })}
        keyboardShouldPersistTaps="handled"
      >
        {props.error ? <Text style={styles.notice}>{props.error}</Text> : null}
        {!props.transcript && !props.error ? (
          <Text style={styles.notice}>会話を読み込み中…</Text>
        ) : null}
        {props.transcript && messages.length === 0 ? (
          <Text style={styles.notice}>{props.bot.name} に話しかけてみましょう</Text>
        ) : null}
        {messages.map((message) => (
          <PodMessageView key={message.id} message={message} handlers={props.handlers} />
        ))}
        {showTyping ? <PodTypingBubble /> : null}
      </ScrollView>

      <View pointerEvents="none" style={[styles.headerScrim, { height: props.topInset + 54 }]} />
      <View style={[styles.header, { top: props.topInset + 6 }]} pointerEvents="box-none">
        <View style={styles.headerLeft} pointerEvents="box-none">
          {props.wide ? null : (
            <Pressable
              testID="pod-back"
              accessibilityRole="button"
              accessibilityLabel="戻る"
              onPress={props.onBack}
              style={[styles.circle, podFloatShadow(theme)]}
            >
              <BackIcon color={theme.ink} />
            </Pressable>
          )}
          <Pressable
            testID="pod-bot-pill"
            accessibilityRole="button"
            accessibilityLabel="スレッド切替"
            onPress={props.onOpenThreads}
            style={[styles.botPill, podFloatShadow(theme)]}
          >
            <PodBotGlyph glyph={props.glyphOf(props.bot)} size={26} ringColor={theme.glass} />
            <View style={styles.botPillText}>
              <Text numberOfLines={1} style={styles.botPillName}>
                {props.bot.name}
              </Text>
              <Text numberOfLines={1} style={styles.botPillThread}>
                {(props.thread?.home ?? true) ? 'Home' : props.thread?.title} · タップでスレッド切替
              </Text>
            </View>
          </Pressable>
        </View>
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

      <View style={[styles.dock, { paddingBottom: 12 + props.bottomInset }]}>
        {props.draftImages.length > 0 ? (
          <View style={styles.previewBar}>
            {props.draftImages.map((image) => (
              <View key={image.id} style={styles.previewChip}>
                {image.previewUri ? (
                  <Image source={{ uri: image.previewUri }} style={styles.previewImage} />
                ) : null}
                <Pressable
                  accessibilityLabel="添付を外す"
                  onPress={() => props.onRemoveImage(image.id)}
                  style={styles.previewRemove}
                >
                  <CloseIcon color="#FFFFFF" size={10} />
                </Pressable>
              </View>
            ))}
          </View>
        ) : null}
        <View style={styles.composerRow}>
          <Pressable
            testID="pod-attach"
            accessibilityRole="button"
            accessibilityLabel="スクショ・写真を添付"
            onPress={props.onAttach}
            style={[styles.circleLg, podFloatShadow(theme)]}
          >
            <PlusIcon color={theme.ink} size={19} />
          </Pressable>
          <View style={[styles.composerPill, podFloatShadow(theme)]}>
            <TextInput
              testID="pod-composer-input"
              value={props.draftText}
              onChangeText={props.onDraftText}
              placeholder={`${props.bot.name} に話しかける`}
              placeholderTextColor={theme.ink3}
              multiline
              // One row tall until the text wraps; react-native-web reads it as the textarea's rows.
              numberOfLines={Platform.OS === 'web' ? 1 : undefined}
              style={styles.input}
            />
            <Pressable
              testID="pod-send"
              accessibilityRole="button"
              accessibilityLabel={canSend ? '送信' : '音声入力'}
              onPress={canSend ? props.onSend : props.onMic}
              style={[styles.sendCircle, canSend && styles.sendActive]}
            >
              {canSend ? (
                <ArrowUpIcon color={theme.pillButtonText} />
              ) : (
                <MicIcon color={theme.ink2} />
              )}
            </Pressable>
          </View>
        </View>
      </View>
    </KeyboardAvoidingView>
  )
}

function createStyles(theme: PodTheme) {
  return StyleSheet.create({
    pane: { flex: 1, backgroundColor: theme.bg },
    empty: { alignItems: 'center', justifyContent: 'center' },
    emptyText: { color: theme.ink3, fontSize: 13 },
    messages: { flex: 1 },
    messagesContent: { paddingHorizontal: 14, gap: 8 },
    notice: { color: theme.ink3, fontSize: 12, textAlign: 'center', paddingVertical: 8 },
    headerScrim: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      zIndex: 14,
      backgroundColor: theme.mode === 'dark' ? 'rgba(12,12,12,0.86)' : 'rgba(255,255,255,0.86)'
    },
    header: {
      position: 'absolute',
      left: 12,
      right: 12,
      zIndex: 15,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8
    },
    headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
    circle: {
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: theme.glass,
      alignItems: 'center',
      justifyContent: 'center'
    },
    botPill: {
      height: 40,
      flexShrink: 1,
      borderRadius: 999,
      paddingLeft: 8,
      paddingRight: 14,
      backgroundColor: theme.glass,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8
    },
    botPillText: { flexShrink: 1, minWidth: 0 },
    botPillName: { fontSize: 13.5, fontWeight: '600', color: theme.ink, maxWidth: 190 },
    botPillThread: { fontSize: 10, color: theme.ink3, maxWidth: 190 },
    dock: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      paddingHorizontal: 12,
      paddingTop: 10,
      gap: 8,
      backgroundColor: theme.mode === 'dark' ? 'rgba(12,12,12,0.92)' : 'rgba(255,255,255,0.92)'
    },
    previewBar: { flexDirection: 'row', gap: 8, paddingLeft: 52 },
    previewChip: {
      width: 56,
      height: 56,
      borderRadius: 12,
      overflow: 'hidden',
      backgroundColor: theme.surfaceSoft
    },
    previewImage: { width: 56, height: 56 },
    previewRemove: {
      position: 'absolute',
      top: 3,
      right: 3,
      width: 18,
      height: 18,
      borderRadius: 9,
      backgroundColor: 'rgba(0,0,0,0.6)',
      alignItems: 'center',
      justifyContent: 'center'
    },
    composerRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
    circleLg: {
      width: 42,
      height: 42,
      borderRadius: 21,
      backgroundColor: theme.glass,
      alignItems: 'center',
      justifyContent: 'center'
    },
    composerPill: {
      flex: 1,
      minHeight: 42,
      borderRadius: 21,
      backgroundColor: theme.glass,
      paddingLeft: 15,
      paddingRight: 5,
      paddingVertical: 4,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6
    },
    input: {
      flex: 1,
      color: theme.ink,
      fontSize: 14,
      maxHeight: 120,
      paddingVertical: Platform.OS === 'web' ? 8 : 6
    },
    sendCircle: {
      width: 32,
      height: 32,
      borderRadius: 16,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.surfaceSoft
    },
    sendActive: { backgroundColor: theme.pillButton }
  })
}
