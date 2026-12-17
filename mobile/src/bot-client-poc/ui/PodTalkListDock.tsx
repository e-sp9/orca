import { listJa } from '../locales/pod-list-ja'
import { Diamond } from './PodVector'
import { useMemo, useState, type Ref } from 'react'
import {
  type GestureResponderEvent,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View
} from 'react-native'
import { CloseIcon, PlusIcon, SearchIcon } from './PodIcons'
import type { PodView } from './PodOverlay'
import { POD_TOUCH, podOutline, usePodTheme, type PodTheme } from './pod-theme'
import { usePodKeyboardHeight } from './use-pod-keyboard'

export function PodTalkListDock(props: {
  onOpenNew: (event: GestureResponderEvent) => void
  newOpen: boolean
  bottomInset: number
  fallbackRef: Ref<PodView>
  searchOpen: boolean
  query: string
  needsTotal: number
  /** The list shows only what waits on you. */
  needsActive: boolean
  onToggleNeeds: () => void
  onQuery: (query: string) => void
  onOpenSearch: () => void
  onCloseSearch: () => void
  onHeight: (height: number) => void
}) {
  const theme = usePodTheme()
  const styles = useMemo(() => createStyles(theme), [theme])
  const [focused, setFocused] = useState(false)
  const keyboard = usePodKeyboardHeight()
  // Android (edge to edge) reports the keyboard without the navigation bar strip under it; iOS
  // counts the home indicator in.
  const keyboardLift =
    props.searchOpen && keyboard > 0
      ? keyboard + (Platform.OS === 'android' ? props.bottomInset : 0)
      : 0
  const paddingBottom = keyboardLift > 0 ? keyboardLift + 8 : props.bottomInset + 10
  return (
    <View
      style={[styles.dock, { paddingBottom }]}
      onLayout={(event) => props.onHeight(event.nativeEvent.layout.height)}
    >
      {props.searchOpen ? (
        <>
          <View style={[styles.pill, podOutline(theme), focused && styles.focused]}>
            <SearchIcon color={theme.ink2} size={18} />
            <TextInput
              testID="pod-search-input"
              autoFocus
              onFocus={() => setFocused(Platform.OS === 'web')}
              onBlur={() => setFocused(false)}
              value={props.query}
              onChangeText={props.onQuery}
              placeholder={listJa.search}
              placeholderTextColor={theme.ink3}
              returnKeyType="search"
              autoCapitalize="none"
              autoCorrect={false}
              style={styles.input}
            />
          </View>
          <Pressable
            ref={props.fallbackRef}
            testID="pod-search-close"
            accessibilityRole="button"
            accessibilityLabel={listJa.closeSearch}
            onPress={props.onCloseSearch}
            style={styles.circle}
          >
            <CloseIcon color={theme.ink} size={16} />
          </Pressable>
        </>
      ) : (
        <>
          <Pressable
            ref={props.fallbackRef}
            testID="pod-search-open"
            accessibilityRole="button"
            accessibilityLabel={listJa.search}
            onPress={props.onOpenSearch}
            style={styles.circle}
          >
            <SearchIcon color={theme.ink} size={22} />
          </Pressable>
          <Pressable
            testID="pod-filter-needs-you"
            accessibilityRole="button"
            accessibilityState={Platform.OS === 'web' ? undefined : { selected: props.needsActive }}
            aria-pressed={Platform.OS === 'web' ? props.needsActive : undefined}
            accessibilityLabel={listJa.onlyNeeds(props.needsTotal)}
            onPress={props.onToggleNeeds}
            style={[styles.filter, props.needsActive && { backgroundColor: theme.accentSoft }]}
          >
            <Diamond color={theme.accent} />
            <Text style={styles.hint}>
              {listJa.needsYou}
              {props.needsTotal > 0 ? `  ${props.needsTotal}` : ''}
            </Text>
          </Pressable>
          <Pressable
            testID="pod-new-open"
            accessibilityRole="button"
            accessibilityLabel={listJa.create}
            accessibilityState={{ expanded: props.newOpen }}
            onPress={props.onOpenNew}
            style={styles.create}
          >
            <PlusIcon color={theme.bg} size={15} />
            <Text style={styles.createText}>{listJa.create}</Text>
          </Pressable>
        </>
      )}
    </View>
  )
}

function createStyles(theme: PodTheme) {
  return StyleSheet.create({
    dock: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
      paddingHorizontal: 14,
      paddingTop: 8,
      borderTopWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.bg
    },
    circle: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
    filter: {
      minHeight: 48,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 5,
      borderRadius: 10,
      flexShrink: 1
    },
    create: {
      minWidth: 48,
      marginLeft: 'auto',
      minHeight: 48,
      paddingHorizontal: 10,
      borderRadius: 10,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      backgroundColor: theme.ink
    },
    createText: { fontSize: 13, fontWeight: '600', color: theme.bg },
    pill: {
      flex: 1,
      minWidth: 0,
      height: POD_TOUCH + 2,
      borderRadius: 12,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingHorizontal: 16
    },
    focused: { outlineColor: theme.ink, outlineStyle: 'solid', outlineWidth: 2 },
    hint: { flexShrink: 1, fontSize: 13, fontWeight: '600', color: theme.accent },
    input: {
      flex: 1,
      minWidth: 0,
      height: POD_TOUCH,
      color: theme.ink,
      fontSize: 16,
      paddingVertical: 0,
      // The pill is the field's outline; the web preview's own focus ring would double it.
      outlineStyle: 'solid',
      outlineWidth: 0
    }
  })
}
