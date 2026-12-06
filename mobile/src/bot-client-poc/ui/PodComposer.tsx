// The chat's composer: a separate ＋ circle (screenshots, photos) beside the pill input, whose round
// button is the mic until there is something to send, then the send arrow. The input grows with its
// text up to a few lines, and the draft's pictures wait above it in one row that scrolls sideways,
// so many pictures never cover the chat. A message that failed while a newer one was being written
// waits above both, to send again, put back or drop.
import { useEffect, useMemo, useState } from 'react'
import {
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View
} from 'react-native'
import type { PodImageDraft } from '../core/pod-chat-model'
import type { PodDraft } from '../core/pod-outbox'
import { ArrowUpIcon, CloseIcon, MicIcon, PlusIcon } from './PodIcons'
import { POD_CHAT_MAX_WIDTH, podFloatShadow, usePodTheme, type PodTheme } from './pod-theme'

const INPUT_LINE = 22
const INPUT_MAX = 132
const PREVIEW = 60

export type PodFailedSend = {
  status: 'failed' | 'unknown'
  payload: PodDraft
  message: string
  onRetry: () => void
  onRestore: () => void
  onDiscard: () => void
}

function failedSummary(payload: PodDraft): string {
  const words = payload.text.trim().replace(/\s+/g, ' ')
  const pictures = payload.images.length > 0 ? `画像 ${payload.images.length} 枚` : ''
  return [words, pictures].filter(Boolean).join(' · ')
}

/** A placeholder that stays on one line, however long the bot's name. */
export function podAskPlaceholder(name: string): string {
  const letters = [...name]
  const short = letters.length > 16 ? `${letters.slice(0, 15).join('')}…` : name
  return `${short} に話しかける`
}

export function PodComposer(props: {
  botName: string
  draftText: string
  draftImages: readonly PodImageDraft[]
  sending: boolean
  onDraftText: (text: string) => void
  onRemoveImage: (id: string) => void
  onSend: () => void
  onAttach: () => void
  onMic: () => void
  onFocus?: () => void
  onBlur?: () => void
  failed?: PodFailedSend | null
}) {
  const theme = usePodTheme()
  const styles = useMemo(() => createStyles(theme), [theme])
  const [inputHeight, setInputHeight] = useState(INPUT_LINE)
  const canSend =
    !props.sending &&
    props.failed?.status !== 'unknown' &&
    (props.draftText.trim().length > 0 || props.draftImages.length > 0)

  // A sent (or cleared) draft brings the input back to one line.
  useEffect(() => {
    if (props.draftText.length === 0) {
      setInputHeight(INPUT_LINE)
    }
  }, [props.draftText])

  return (
    <View style={styles.column}>
      {props.failed ? <FailedBar failed={props.failed} styles={styles} theme={theme} /> : null}
      {props.draftImages.length > 0 ? (
        <ScrollView
          horizontal
          testID="pod-draft-images"
          style={styles.previewScroll}
          contentContainerStyle={styles.previewBar}
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {props.draftImages.map((image) => (
            <View key={image.id} style={styles.previewChip}>
              {image.previewUri ? (
                <Image source={{ uri: image.previewUri }} style={styles.previewImage} />
              ) : null}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="添付を外す"
                hitSlop={10}
                onPress={() => props.onRemoveImage(image.id)}
                style={styles.previewRemove}
              >
                <CloseIcon color="#FFFFFF" size={10} />
              </Pressable>
            </View>
          ))}
        </ScrollView>
      ) : null}
      <View style={styles.row}>
        <Pressable
          testID="pod-attach"
          accessibilityRole="button"
          accessibilityLabel="スクショ・写真を添付"
          onPress={props.onAttach}
          style={[styles.attach, podFloatShadow(theme)]}
        >
          <PlusIcon color={theme.ink} size={20} />
        </Pressable>
        <View style={[styles.pill, podFloatShadow(theme)]}>
          <TextInput
            testID="pod-composer-input"
            value={props.draftText}
            onChangeText={props.onDraftText}
            onFocus={props.onFocus}
            onBlur={props.onBlur}
            placeholder={podAskPlaceholder(props.botName)}
            placeholderTextColor={theme.ink3}
            multiline
            // One row tall until the text wraps; react-native-web reads it as the textarea's rows.
            numberOfLines={Platform.OS === 'web' ? 1 : undefined}
            onContentSizeChange={(event) => setInputHeight(event.nativeEvent.contentSize.height)}
            style={[
              styles.input,
              { height: Math.min(INPUT_MAX, Math.max(INPUT_LINE, inputHeight)) }
            ]}
          />
          <Pressable
            testID="pod-send"
            accessibilityRole="button"
            accessibilityLabel={canSend ? '送信' : '音声入力'}
            onPress={canSend ? props.onSend : props.onMic}
            style={[styles.send, canSend && styles.sendActive]}
          >
            {canSend ? (
              <ArrowUpIcon color={theme.pillButtonText} size={17} />
            ) : (
              <MicIcon color={theme.ink2} size={17} />
            )}
          </Pressable>
        </View>
      </View>
    </View>
  )
}

function createStyles(theme: PodTheme) {
  return StyleSheet.create({
    column: {
      width: '100%',
      maxWidth: POD_CHAT_MAX_WIDTH + 24,
      alignSelf: 'center',
      paddingHorizontal: 12,
      gap: 8
    },
    // One row, never taller than a picture: more pictures scroll sideways.
    previewScroll: { flexGrow: 0, maxHeight: PREVIEW },
    previewBar: { flexDirection: 'row', gap: 8, paddingLeft: 56, paddingRight: 4 },
    previewChip: {
      width: PREVIEW,
      height: PREVIEW,
      borderRadius: 14,
      overflow: 'hidden',
      backgroundColor: theme.surfaceSoft,
      borderWidth: 1,
      borderColor: theme.borderStrong
    },
    previewImage: { width: PREVIEW, height: PREVIEW },
    previewRemove: {
      position: 'absolute',
      top: 4,
      right: 4,
      width: 20,
      height: 20,
      borderRadius: 10,
      backgroundColor: 'rgba(0,0,0,0.62)',
      alignItems: 'center',
      justifyContent: 'center'
    },
    row: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
    attach: {
      width: 46,
      height: 46,
      borderRadius: 23,
      alignItems: 'center',
      justifyContent: 'center'
    },
    pill: {
      flex: 1,
      minHeight: 46,
      borderRadius: 23,
      paddingLeft: 16,
      paddingRight: 5,
      paddingVertical: 5,
      flexDirection: 'row',
      alignItems: 'flex-end',
      gap: 6
    },
    input: {
      flex: 1,
      color: theme.ink,
      fontSize: 16,
      lineHeight: INPUT_LINE,
      marginVertical: 7,
      paddingTop: 0,
      paddingBottom: 0,
      textAlignVertical: 'center'
    },
    send: {
      width: 36,
      height: 36,
      borderRadius: 18,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.surfaceSoft
    },
    sendActive: { backgroundColor: theme.pillButton },
    failed: {
      marginLeft: 54,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      minHeight: 40,
      paddingLeft: 12,
      paddingRight: 4,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: theme.borderStrong,
      backgroundColor: theme.surface
    },
    failedBody: { flex: 1, minWidth: 0, paddingVertical: 5 },
    failedTitle: { fontSize: 12, fontWeight: '600', color: theme.accent },
    failedText: { fontSize: 12.5, color: theme.ink2 },
    failedAction: { paddingHorizontal: 9, paddingVertical: 7, borderRadius: 14 },
    failedActionText: { fontSize: 12.5, fontWeight: '600', color: theme.ink },
    failedClose: {
      width: 28,
      height: 28,
      borderRadius: 14,
      alignItems: 'center',
      justifyContent: 'center'
    }
  })
}

function FailedBar({
  failed,
  styles,
  theme
}: {
  failed: PodFailedSend
  styles: ReturnType<typeof createStyles>
  theme: PodTheme
}) {
  const unknown = failed.status === 'unknown'
  return (
    <View
      testID={unknown ? 'pod-send-unknown' : 'pod-send-failed'}
      style={styles.failed}
      accessibilityLiveRegion="polite"
    >
      <View style={styles.failedBody} accessible accessibilityLabel={failed.message}>
        <Text numberOfLines={unknown ? undefined : 1} style={styles.failedTitle}>
          {failed.message || '送信できませんでした'}
        </Text>
        <Text numberOfLines={1} style={styles.failedText}>
          {failedSummary(failed.payload)}
        </Text>
      </View>
      <Pressable
        testID="pod-send-failed-retry"
        accessibilityRole="button"
        onPress={failed.onRetry}
        style={styles.failedAction}
      >
        <Text style={styles.failedActionText}>再送</Text>
      </Pressable>
      <Pressable
        testID="pod-send-failed-restore"
        accessibilityRole="button"
        accessibilityLabel="入力欄に戻す"
        onPress={failed.onRestore}
        style={styles.failedAction}
      >
        <Text style={styles.failedActionText}>戻す</Text>
      </Pressable>
      <Pressable
        testID="pod-send-failed-discard"
        accessibilityRole="button"
        accessibilityLabel="メッセージを破棄"
        hitSlop={6}
        onPress={failed.onDiscard}
        style={styles.failedClose}
      >
        <CloseIcon color={theme.ink3} size={11} />
      </Pressable>
    </View>
  )
}
