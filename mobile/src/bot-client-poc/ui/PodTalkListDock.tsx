// The bottom of the talk list, in the thumb's reach: a quick switch to what waits on you and the
// groups button beside a wide search pill. On the search screen it becomes the search field with a ✕ to leave, and rides
// on the soft keyboard. The list scrolls and fades out under it.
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
import { CloseIcon, FilterIcon, SearchIcon } from './PodIcons'
import type { PodView } from './PodOverlay'
import { GroupsIcon } from './PodOrganizeIcons'
import { POD_TOUCH, podFloatShadow, usePodTheme, type PodTheme } from './pod-theme'
import { usePodKeyboardHeight } from './use-pod-keyboard'

export function PodTalkListDock(props: {
  bottomInset: number
  fallbackRef: Ref<PodView>
  searchOpen: boolean
  query: string
  needsTotal: number
  /** The list shows only what waits on you. */
  needsActive: boolean
  onToggleNeeds: () => void
  /** Make, edit and sort the person's groups. */
  onOpenGroups: (event: GestureResponderEvent) => void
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
          <View style={[styles.pill, podFloatShadow(theme), focused && styles.focused]}>
            <SearchIcon color={theme.ink2} size={18} />
            <TextInput
              testID="pod-search-input"
              autoFocus
              onFocus={() => setFocused(Platform.OS === 'web')}
              onBlur={() => setFocused(false)}
              value={props.query}
              onChangeText={props.onQuery}
              placeholder="検索"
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
            accessibilityLabel="検索を閉じる"
            onPress={props.onCloseSearch}
            style={[styles.circle, podFloatShadow(theme)]}
          >
            <CloseIcon color={theme.ink} size={16} />
          </Pressable>
        </>
      ) : (
        <>
          <Pressable
            testID="pod-filter-needs-you"
            accessibilityRole="button"
            accessibilityState={{ selected: props.needsActive }}
            accessibilityLabel={`要確認のみ表示（${props.needsTotal} 件）`}
            onPress={props.onToggleNeeds}
            style={[styles.circle, podFloatShadow(theme), props.needsActive && styles.circleActive]}
          >
            <FilterIcon color={props.needsActive ? theme.pillButtonText : theme.ink} size={19} />
            {props.needsTotal > 0 && !props.needsActive ? <View style={styles.circleDot} /> : null}
          </Pressable>
          <Pressable
            ref={props.fallbackRef}
            testID="pod-groups-open"
            accessibilityRole="button"
            accessibilityLabel="グループを管理"
            onPress={props.onOpenGroups}
            style={[styles.circle, podFloatShadow(theme)]}
          >
            <GroupsIcon color={theme.ink} size={19} />
          </Pressable>
          <Pressable
            testID="pod-search-open"
            accessibilityRole="button"
            accessibilityLabel="検索"
            onPress={props.onOpenSearch}
            style={[styles.pill, podFloatShadow(theme)]}
          >
            <SearchIcon color={theme.ink2} size={18} />
            <Text style={styles.hint}>検索</Text>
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
      gap: 10,
      paddingHorizontal: 12,
      paddingTop: 8
    },
    circle: {
      width: POD_TOUCH,
      height: POD_TOUCH,
      borderRadius: POD_TOUCH / 2,
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0
    },
    circleActive: { backgroundColor: theme.pillButton, borderColor: theme.pillButton },
    circleDot: {
      position: 'absolute',
      top: 7,
      right: 7,
      width: 10,
      height: 10,
      borderRadius: 5,
      backgroundColor: theme.accent,
      borderWidth: 2,
      borderColor: theme.floating
    },
    pill: {
      flex: 1,
      minWidth: 0,
      height: POD_TOUCH + 2,
      borderRadius: (POD_TOUCH + 2) / 2,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingHorizontal: 16
    },
    focused: { outlineColor: theme.ink, outlineStyle: 'solid', outlineWidth: 2 },
    hint: { fontSize: 16, color: theme.ink3 },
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
