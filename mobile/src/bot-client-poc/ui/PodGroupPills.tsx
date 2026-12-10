// The group pills under the list's top buttons, once the person has made a group: "すべて", one
// pill per group (a small dot when a bot inside waits on the person, or is working), and a quiet
// chip at the end that opens the groups for editing. One row that scrolls sideways.
import { useMemo, type Ref } from 'react'
import {
  type GestureResponderEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View
} from 'react-native'
import type { PodGroupPill } from '../core/pod-group-view'
import type { PodView } from './PodOverlay'
import { PencilIcon } from './PodIcons'
import { usePodTheme, type PodTheme } from './pod-theme'

const PILL = 36

export function PodGroupPills(props: {
  pills: readonly PodGroupPill[]
  /** The pill picked, or null for "すべて". */
  groupId: string | null
  activeRef: Ref<PodView>
  onGroup: (groupId: string | null) => void
  onManage: (event: GestureResponderEvent) => void
}) {
  const theme = usePodTheme()
  const styles = useMemo(() => createStyles(theme), [theme])
  const all = { id: null, name: 'すべて', mark: null, count: null }
  return (
    <ScrollView
      horizontal
      testID="pod-group-pills"
      style={styles.scroll}
      contentContainerStyle={styles.row}
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
    >
      {[all, ...props.pills].map((pill) => {
        const active = pill.id === props.groupId
        const state =
          pill.mark === 'needs-you' ? '、要確認あり' : pill.mark === 'working' ? '、実行中あり' : ''
        return (
          <Pressable
            ref={active ? props.activeRef : undefined}
            key={pill.id ?? 'all'}
            testID={`pod-group-pill-${pill.id ?? 'all'}`}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            accessibilityLabel={
              pill.count === null ? pill.name : `${pill.name}（${pill.count} 件${state}）`
            }
            hitSlop={6}
            onPress={() => props.onGroup(pill.id)}
            style={[styles.pill, active && styles.pillActive]}
          >
            {pill.mark ? (
              <View
                style={[
                  styles.dot,
                  { backgroundColor: pill.mark === 'needs-you' ? theme.accent : theme.online }
                ]}
              />
            ) : null}
            <Text numberOfLines={1} style={[styles.text, active && styles.textActive]}>
              {pill.name}
            </Text>
          </Pressable>
        )
      })}
      <Pressable
        testID="pod-group-manage"
        accessibilityRole="button"
        accessibilityLabel="グループを編集"
        hitSlop={6}
        onPress={props.onManage}
        style={[styles.pill, styles.manage]}
      >
        <PencilIcon color={theme.ink2} size={13} />
        <Text style={styles.manageText}>編集</Text>
      </Pressable>
    </ScrollView>
  )
}

function createStyles(theme: PodTheme) {
  return StyleSheet.create({
    scroll: { flexGrow: 0, flexShrink: 0 },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 12,
      paddingTop: 2,
      paddingBottom: 6
    },
    pill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      minHeight: PILL,
      maxWidth: 190,
      borderRadius: PILL / 2,
      paddingHorizontal: 14,
      paddingVertical: 6,
      backgroundColor: theme.surfaceHover
    },
    pillActive: { backgroundColor: theme.pillButton },
    text: { flexShrink: 1, fontSize: 14, fontWeight: '500', color: theme.ink },
    textActive: { color: theme.pillButtonText },
    dot: { width: 7, height: 7, borderRadius: 3.5, flexShrink: 0 },
    manage: {
      backgroundColor: 'transparent',
      borderWidth: 1,
      borderColor: theme.borderStrong,
      paddingHorizontal: 12
    },
    manageText: { fontSize: 13.5, color: theme.ink2 }
  })
}
