// Search inside the open chat: a compact floating row under the chat's header. The pill holds the
// words to look for, which hit is shown of how many ("2 / 3") and the arrows to the hit before and
// after it; the circle beside it closes the search. The look matches the talk list's search pill.
import { chatJa } from '../locales/pod-chat-ja'
import { useMemo, useRef, useState, type ComponentRef } from 'react'
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { CloseIcon, ChevronDownIcon, SearchIcon } from './PodIcons'
import { ChevronUpIcon } from './PodMenuIcons'
import { usePodOverlayFocus, type PodFocusTarget } from './PodOverlay'
import { POD_CHAT_MAX_WIDTH, POD_TOUCH, podOutline, usePodTheme, type PodTheme } from './pod-theme'

export const POD_CHAT_SEARCH_ROW = POD_TOUCH

export function PodChatSearchBar(props: {
  top: number
  origin: PodFocusTarget
  covered: boolean
  query: string
  /** "2 / 3", or "0 / 0" when nothing matches. */
  count: string
  /** There is a hit to move from. */
  canStep: boolean
  onQuery: (query: string) => void
  onStep: (step: 1 | -1) => void
  onClose: () => void
  /** The field has the keyboard: the composer stays where it is instead of riding up with it. */
  onFocusChange: (focused: boolean) => void
}) {
  const theme = usePodTheme()
  const styles = useMemo(() => createStyles(theme), [theme])
  const [ringed, setRinged] = useState(false)
  const input = useRef<ComponentRef<typeof TextInput>>(null)
  const web = Platform.OS === 'web'
  usePodOverlayFocus(() => input.current, props.origin, !props.covered)
  const arrow = props.canStep ? theme.ink : theme.ink3
  return (
    <View style={[styles.wrap, { top: props.top }]} pointerEvents="box-none">
      <View style={styles.row} pointerEvents="box-none" testID="pod-chat-search">
        <View style={[styles.pill, podOutline(theme), ringed && styles.ringed]}>
          <SearchIcon color={theme.ink2} size={17} />
          <TextInput
            testID="pod-chat-search-input"
            ref={input}
            accessibilityLabel={chatJa.searchChat}
            value={props.query}
            onChangeText={props.onQuery}
            onFocus={() => {
              setRinged(web)
              props.onFocusChange(true)
            }}
            onBlur={() => {
              setRinged(false)
              props.onFocusChange(false)
            }}
            // Enter moves to the hit before, as the up arrow does: a search starts at the newest.
            onSubmitEditing={() => props.onStep(-1)}
            submitBehavior="submit"
            blurOnSubmit={web ? false : undefined}
            // React Native Web stops the key before it reaches the overlay's document listener.
            onKeyPress={
              web
                ? (event) => {
                    const key = event.nativeEvent
                    if (key.key === 'Escape' && !('isComposing' in key && key.isComposing)) {
                      event.preventDefault()
                      props.onClose()
                    }
                  }
                : undefined
            }
            placeholder={chatJa.searchChat}
            placeholderTextColor={theme.ink3}
            returnKeyType="search"
            autoCapitalize="none"
            autoCorrect={false}
            style={styles.input}
          />
          {props.query.trim().length > 0 ? (
            <Text
              testID="pod-chat-search-count"
              accessibilityLiveRegion="polite"
              accessibilityLabel={chatJa.results(props.count)}
              allowFontScaling={false}
              style={styles.count}
            >
              {props.count}
            </Text>
          ) : null}
          <Pressable
            testID="pod-chat-search-prev"
            accessibilityRole="button"
            accessibilityLabel={chatJa.previousResult}
            accessibilityState={{ disabled: !props.canStep }}
            disabled={!props.canStep}
            hitSlop={{ top: 6, bottom: 6 }}
            onPress={() => props.onStep(-1)}
            style={styles.step}
          >
            <ChevronUpIcon color={arrow} />
          </Pressable>
          <Pressable
            testID="pod-chat-search-next"
            accessibilityRole="button"
            accessibilityLabel={chatJa.nextResult}
            accessibilityState={{ disabled: !props.canStep }}
            disabled={!props.canStep}
            hitSlop={{ top: 6, bottom: 6 }}
            onPress={() => props.onStep(1)}
            style={styles.step}
          >
            <ChevronDownIcon color={arrow} size={16} />
          </Pressable>
        </View>
        <Pressable
          testID="pod-chat-search-close"
          accessibilityRole="button"
          accessibilityLabel={chatJa.closeSearch}
          onPress={props.onClose}
          style={[styles.circle, podOutline(theme)]}
        >
          <CloseIcon color={theme.ink} size={16} />
        </Pressable>
      </View>
    </View>
  )
}

function createStyles(theme: PodTheme) {
  const row = POD_CHAT_SEARCH_ROW
  return StyleSheet.create({
    wrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
    row: {
      width: '100%',
      maxWidth: POD_CHAT_MAX_WIDTH + 24,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 12
    },
    pill: {
      flex: 1,
      minWidth: 0,
      height: row,
      borderRadius: 12,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingLeft: 14,
      paddingRight: 4
    },
    ringed: { outlineColor: theme.ink, outlineStyle: 'solid', outlineWidth: 2 },
    input: {
      flex: 1,
      minWidth: 0,
      height: row,
      color: theme.ink,
      fontSize: 15.5,
      paddingVertical: 0,
      // The pill is the field's outline; the web preview's own focus ring would double it.
      outlineStyle: 'solid',
      outlineWidth: 0
    },
    count: {
      flexShrink: 0,
      color: theme.ink3,
      fontSize: 13,
      fontVariant: ['tabular-nums'],
      marginRight: 2
    },
    step: {
      width: 36,
      height: 36,
      borderRadius: 18,
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0
    },
    circle: {
      width: row,
      height: row,
      borderRadius: 12,
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0
    }
  })
}
