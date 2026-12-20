import { chatJa } from '../locales/pod-chat-ja'
import type { GestureResponderEvent, TextInputInstance } from 'react-native'
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentProps,
  type ReactNode
} from 'react'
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
import { useTextInputContentHeight } from '../../platform/text-input/text-input-content-height'
import type { PodImageDraft, PodPickerState } from '../core/pod-chat-model'
import type { PodDraft } from '../core/pod-outbox'
import { ArrowUpIcon, CloseIcon, ImageIcon } from './PodIcons'
import { usePodSpeechInterrupt } from './use-pod-speech-chat'
import {
  POD_CHAT_MAX_WIDTH,
  POD_MIN_TAP_TARGET,
  podOutline,
  usePodTheme,
  type PodTheme
} from './pod-theme'

const INPUT_LINE = 22
const INPUT_MAX = 132
const PREVIEW = 60
/** The ＋ and the send arrow. */
const ROUND = 38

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
  return `${short}に聞く`
}

export type PodDraftText = {
  current: () => string
  subscribe: (listener: () => void) => () => void
}

export function ChatComposer({
  draftText,
  ...props
}: Omit<ComponentProps<typeof PodComposer>, 'draftText'> & { draftText: PodDraftText }) {
  const text = useSyncExternalStore(draftText.subscribe, draftText.current, draftText.current)
  // Typing (voice input too) or sending stops a reply being read aloud.
  const interrupt = usePodSpeechInterrupt()
  return (
    <PodComposer
      {...props}
      draftText={text}
      onDraftText={(next) => {
        interrupt()
        props.onDraftText(next)
      }}
      onSend={() => {
        interrupt()
        props.onSend()
      }}
    />
  )
}

export function PodComposer(props: {
  botName: string
  draftText: string
  draftImages: readonly PodImageDraft[]
  sending: boolean
  canCompose: boolean
  picker: PodPickerState
  onDraftText: (text: string) => void
  onRemoveImage: (id: string) => void
  onSend: () => void
  onAttach: (event: GestureResponderEvent) => void
  onFocus?: () => void
  onBlur?: () => void
  failed?: PodFailedSend | null
  /** A control beside the send button (reading aloud's switch). */
  accessory?: ReactNode
  /** A bar above the field (reading aloud's state). */
  notice?: ReactNode
}) {
  const theme = usePodTheme()
  const styles = useMemo(() => createStyles(theme), [theme])
  const input = useRef<TextInputInstance>(null)
  const webHeight = useTextInputContentHeight(input, props.draftText)
  const [inputHeight, setInputHeight] = useState(INPUT_LINE)
  const [focused, setFocused] = useState(false)
  const attaching = props.picker === 'attaching'
  const pickerBusy = props.picker !== 'idle'
  const attachDisabled = pickerBusy || !props.canCompose
  const canSend =
    props.canCompose &&
    !props.sending &&
    !attaching &&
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
      {!props.canCompose ? <Text style={styles.noChat}>{chatJa.noChat}</Text> : null}
      {props.failed ? (
        <FailedBar failed={props.failed} styles={styles} theme={theme} attaching={attaching} />
      ) : null}
      {props.notice}
      <View style={[styles.pill, podOutline(theme), focused && styles.focused]}>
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
                  accessibilityLabel={chatJa.removeAttachment}
                  onPress={() => props.onRemoveImage(image.id)}
                  style={styles.previewRemove}
                >
                  <View style={styles.previewRemoveIcon} pointerEvents="none">
                    <CloseIcon color="#FFFFFF" size={10} />
                  </View>
                </Pressable>
              </View>
            ))}
          </ScrollView>
        ) : null}
        <View style={styles.row}>
          <Pressable
            testID="pod-attach"
            accessibilityRole="button"
            accessibilityLabel={pickerBusy ? chatJa.loadingImage : chatJa.attachPhoto}
            accessibilityState={{
              disabled: attachDisabled,
              busy: pickerBusy
            }}
            disabled={attachDisabled}
            hitSlop={6}
            onPress={props.onAttach}
            style={({ pressed }) => [
              styles.round,

              (pressed || attachDisabled) && styles.pressed
            ]}
          >
            <ImageIcon color={theme.ink} size={19} />
          </Pressable>
          <TextInput
            ref={input}
            testID="pod-composer-input"
            editable={props.canCompose}
            accessibilityState={{ disabled: !props.canCompose }}
            value={props.draftText}
            onChangeText={props.onDraftText}
            onFocus={() => {
              setFocused(Platform.OS === 'web')
              props.onFocus?.()
            }}
            onBlur={() => {
              setFocused(false)
              props.onBlur?.()
            }}
            placeholder={props.canCompose ? podAskPlaceholder(props.botName) : undefined}
            placeholderTextColor={theme.ink3}
            multiline
            // One row tall until the text wraps; react-native-web reads it as the textarea's rows.
            numberOfLines={Platform.OS === 'web' ? 1 : undefined}
            onContentSizeChange={
              Platform.OS === 'web'
                ? undefined
                : (event) => setInputHeight(event.nativeEvent.contentSize.height)
            }
            style={[
              styles.input,
              { height: Math.min(INPUT_MAX, Math.max(INPUT_LINE, webHeight ?? inputHeight)) }
            ]}
          />
          {props.accessory}
          <Pressable
            testID="pod-send"
            accessibilityRole="button"
            accessibilityLabel={chatJa.send}
            accessibilityState={{ disabled: !canSend }}
            disabled={!canSend}
            hitSlop={6}
            onPress={props.onSend}
            style={({ pressed }) => [
              styles.round,
              canSend ? styles.sendReady : styles.sendResting,
              pressed && styles.pressed
            ]}
          >
            <ArrowUpIcon color={canSend ? theme.onTint : theme.ink3} size={17} />
          </Pressable>
        </View>
      </View>
    </View>
  )
}

function createStyles(theme: PodTheme) {
  return StyleSheet.create({
    noChat: { color: theme.ink2, fontSize: 13, paddingHorizontal: 10 },
    column: {
      width: '100%',
      maxWidth: POD_CHAT_MAX_WIDTH + 24,
      alignSelf: 'center',
      paddingHorizontal: 12,
      gap: 8
    },
    pill: { borderRadius: 14, paddingHorizontal: 6, paddingVertical: 6 },
    focused: { outlineColor: theme.ink, outlineStyle: 'solid', outlineWidth: 2 },
    // One row, never taller than a picture: more pictures scroll sideways.
    previewScroll: { flexGrow: 0, maxHeight: PREVIEW, marginBottom: 6 },
    previewBar: { flexDirection: 'row', gap: 8, paddingHorizontal: 4, paddingTop: 2 },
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
      top: 0,
      right: 0,
      width: POD_MIN_TAP_TARGET,
      height: POD_MIN_TAP_TARGET,
      alignItems: 'flex-end',
      padding: 4
    },
    previewRemoveIcon: {
      width: 20,
      height: 20,
      borderRadius: 10,
      backgroundColor: 'rgba(0,0,0,0.62)',
      alignItems: 'center',
      justifyContent: 'center'
    },
    row: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
    round: {
      width: ROUND,
      height: ROUND,
      borderRadius: 10,
      alignItems: 'center',
      justifyContent: 'center'
    },

    pressed: { opacity: 0.7 },
    input: {
      flex: 1,
      color: theme.ink,
      fontSize: 16,
      lineHeight: INPUT_LINE,
      marginVertical: (ROUND - INPUT_LINE) / 2,
      paddingTop: 0,
      paddingBottom: 0,
      textAlignVertical: 'center',
      // The pill is the field's outline; the web preview's own focus ring would double it.
      outlineStyle: 'solid',
      outlineWidth: 0
    },
    sendReady: { backgroundColor: theme.tint },
    // Nothing to send yet: the arrow rests, plainly not a button to press.
    sendResting: { backgroundColor: theme.surfaceSoft, opacity: 0.55 },
    failed: {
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
    failedAction: {
      minHeight: POD_MIN_TAP_TARGET,
      minWidth: POD_MIN_TAP_TARGET,
      justifyContent: 'center',
      alignItems: 'center',
      paddingHorizontal: 9,
      paddingVertical: 7,
      borderRadius: 14
    },
    failedActionText: { fontSize: 12.5, fontWeight: '600', color: theme.ink },
    failedClose: {
      width: POD_MIN_TAP_TARGET,
      height: POD_MIN_TAP_TARGET,
      borderRadius: 14,
      alignItems: 'center',
      justifyContent: 'center'
    }
  })
}

function FailedBar({
  failed,
  styles,
  theme,
  attaching
}: {
  attaching: boolean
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
          {failed.message || chatJa.sendFailed}
        </Text>
        <Text numberOfLines={1} style={styles.failedText}>
          {failedSummary(failed.payload)}
        </Text>
      </View>
      <Pressable
        testID="pod-send-failed-retry"
        accessibilityRole="button"
        disabled={attaching}
        accessibilityState={{ disabled: attaching }}
        onPress={failed.onRetry}
        style={styles.failedAction}
      >
        <Text style={styles.failedActionText}>{chatJa.resend}</Text>
      </Pressable>
      <Pressable
        testID="pod-send-failed-restore"
        accessibilityRole="button"
        accessibilityLabel={chatJa.restoreInput}
        onPress={failed.onRestore}
        style={styles.failedAction}
      >
        <Text style={styles.failedActionText}>{chatJa.restore}</Text>
      </Pressable>
      <Pressable
        testID="pod-send-failed-discard"
        accessibilityRole="button"
        accessibilityLabel={chatJa.discard}
        hitSlop={6}
        onPress={failed.onDiscard}
        style={styles.failedClose}
      >
        <CloseIcon color={theme.ink3} size={11} />
      </Pressable>
    </View>
  )
}
