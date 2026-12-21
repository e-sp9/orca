// The person's groups in one sheet: each with how many bots are in it, moved up or down the order
// (dragged by its grip, or a step at a time with its arrows), renamed in place, or deleted (its
// bots go back to no group, nothing else about them changes; a second tap confirms). New groups
// are made at the bottom, by name or from a suggested one. While a name is being edited, no row
// can be dragged.
import { sectionsJa } from '../locales/pod-sections-ja'
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import {
  podGroupInputName,
  podGroupNameProblem,
  podGroupNameProblemText,
  type PodBotGroup,
  type PodBotGroups,
  type PodGroupOp
} from '../core/pod-bot-groups'
import type { PodBot } from '../core/pod-chat-model'
import { PodGroupCreate } from './PodGroupCreate'
import { CheckIcon, CloseIcon, PencilIcon } from './PodIcons'
import { ArrowDownIcon, ArrowUpSmallIcon, TrashIcon } from './PodOrganizeIcons'
import { podFocus, type PodFocusTarget, type PodView } from './PodOverlay'
import { PodSheet } from './PodSheet'
import { PodSortHandleRow } from './PodSortHandleRow'
import { usePodTheme, type PodTheme } from './pod-theme'
import { usePodSortable } from './use-pod-sortable'

const BUTTON = 40

export function PodGroupManageSheet(props: {
  groups: PodBotGroups
  bots: readonly PodBot[]
  bottomInset: number
  topInset: number
  origin: PodFocusTarget
  onClose: () => void
  storageNotice?: ReactNode
  onChange: (op: PodGroupOp) => void
  onCreate: (name: string) => boolean
}) {
  const theme = usePodTheme()
  const styles = useMemo(() => createStyles(theme), [theme])
  const [editing, setEditing] = useState<{ id: string; name: string; deleting: boolean } | null>(
    null
  )
  const pendingRenameFocus = useRef<string | null>(null)
  useLayoutEffect(() => {
    // A removed row has no edit button to consume the request in this commit.
    pendingRenameFocus.current = null
  }, [editing])
  const { groups } = props.groups
  const ids = useMemo(() => groups.map((group) => group.id), [groups])
  const context = JSON.stringify([editing?.id, groups.map(({ id, name }) => [id, name])])
  const sortable = usePodSortable({
    ids,
    axis: 'y',
    context,
    enabled: editing === null && groups.length >= 2,
    onPlace: (groupId, index) => props.onChange({ kind: 'place', groupId, index })
  })
  const sorting = sortable.drag
  const count = (group: PodBotGroup) =>
    props.bots.filter((bot) => props.groups.memberOf.get(bot.id) === group.id).length
  const problem = editing ? podGroupNameProblem(props.groups, editing.name, editing.id) : null
  const finishEditing = (groupId: string) => {
    if (Platform.OS === 'web') {
      pendingRenameFocus.current = groupId
    }
    setEditing(null)
  }
  const save = () => {
    if (editing && problem === null) {
      props.onChange({ kind: 'rename', groupId: editing.id, name: editing.name })
      finishEditing(editing.id)
    }
  }
  const button = (
    testID: string,
    label: string,
    icon: (color: string) => ReactNode,
    onPress: () => void,
    disabled = false,
    ref?: (node: PodView | null) => void
  ) => (
    <Pressable
      ref={ref}
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: disabled || sorting?.landing === true }}
      disabled={disabled || sorting?.landing === true}
      hitSlop={4}
      onPress={onPress}
      style={({ pressed }) => [styles.button, pressed && styles.buttonPressed]}
    >
      {icon(disabled ? theme.borderStrong : theme.ink2)}
    </Pressable>
  )
  return (
    <PodSheet
      title={sectionsJa.organize}
      onClose={props.onClose}
      bottomInset={props.bottomInset}
      topInset={props.topInset}
      origin={props.origin}
      testID="pod-sheet-groups"
      scroll={{
        ...sortable.scroller.props,
        // A mouse never scrolls the sheet by dragging; a finger on a grip is held by the grip.
        scrollEnabled: Platform.OS === 'web' || !sortable.locked
      }}
    >
      {props.storageNotice}
      {groups.length === 0 ? <Text style={styles.intro}>{sectionsJa.intro}</Text> : null}
      {groups.map((group, index) =>
        editing?.id === group.id ? (
          <View key={group.id} style={styles.editing} testID={`pod-group-edit-${group.id}`}>
            <View style={styles.line}>
              <View style={styles.field}>
                <TextInput
                  testID="pod-group-edit-input"
                  accessibilityLabel={sectionsJa.name}
                  autoFocus
                  value={editing.name}
                  onChangeText={(name) => setEditing({ ...editing, name: podGroupInputName(name) })}
                  onSubmitEditing={save}
                  blurOnSubmit={Platform.OS === 'web' ? false : undefined}
                  returnKeyType="done"
                  style={styles.input}
                />
              </View>
              {button(
                'pod-group-edit-save',
                '名前を保存',
                (color) => (
                  <CheckIcon color={color} size={18} />
                ),
                save,
                problem !== null
              )}
              {button(
                'pod-group-edit-cancel',
                '編集をやめる',
                (color) => (
                  <CloseIcon color={color} size={15} />
                ),
                () => finishEditing(group.id)
              )}
            </View>
            {problem !== null ? (
              <Text style={styles.problem}>{podGroupNameProblemText(problem)}</Text>
            ) : null}
            {editing.deleting ? (
              <View style={styles.line}>
                <Text style={styles.confirmText}>{sectionsJa.confirmRemove(count(group))}</Text>
                <Pressable
                  testID="pod-group-delete-confirm"
                  accessibilityRole="button"
                  onPress={() => {
                    props.onChange({ kind: 'remove', groupId: group.id })
                    setEditing(null)
                  }}
                  style={styles.confirm}
                >
                  <Text style={styles.confirmLabel}>{sectionsJa.remove}</Text>
                </Pressable>
              </View>
            ) : (
              <Pressable
                testID="pod-group-delete"
                accessibilityRole="button"
                onPress={() => setEditing({ ...editing, deleting: true })}
                style={styles.delete}
              >
                <TrashIcon color={theme.statusAccent} size={17} />
                <Text style={styles.deleteText}>{sectionsJa.deleteSection}</Text>
              </Pressable>
            )}
          </View>
        ) : (
          <PodSortHandleRow
            key={group.id}
            testID={`pod-group-row-${group.id}`}
            handleTestID={`pod-group-grip-${group.id}`}
            measureRef={sortable.itemRef(group.id)}
            slide={
              sorting
                ? sorting.id === group.id
                  ? sorting.move
                  : sorting.slides.get(group.id)
                : undefined
            }
            active={sorting?.id === group.id}
            sensor={{
              context,
              canDrag: editing === null && groups.length >= 2,
              disabled: editing !== null || groups.length < 2 || sorting?.landing === true,
              ...sortable.sensorFor(group.id)
            }}
          >
            <View style={styles.rowBody}>
              <Text numberOfLines={1} style={styles.rowName}>
                {group.name}
              </Text>
              <Text style={styles.rowCount}>{count(group)} 件</Text>
            </View>
            {button(
              `pod-group-up-${group.id}`,
              `${group.name} を上へ`,
              (color) => (
                <ArrowUpSmallIcon color={color} />
              ),
              () => props.onChange({ kind: 'move', groupId: group.id, delta: -1 }),
              index === 0
            )}
            {button(
              `pod-group-down-${group.id}`,
              `${group.name} を下へ`,
              (color) => (
                <ArrowDownIcon color={color} />
              ),
              () => props.onChange({ kind: 'move', groupId: group.id, delta: 1 }),
              index === groups.length - 1
            )}
            {button(
              `pod-group-rename-${group.id}`,
              `${group.name} を編集`,
              (color) => (
                <PencilIcon color={color} size={15} />
              ),
              () => {
                pendingRenameFocus.current = null
                setEditing({ id: group.id, name: group.name, deleting: false })
              },
              false,
              Platform.OS === 'web'
                ? (node) => {
                    if (node && pendingRenameFocus.current === group.id) {
                      pendingRenameFocus.current = null
                      podFocus(node)
                    }
                  }
                : undefined
            )}
          </PodSortHandleRow>
        )
      )}
      <Text style={styles.heading}>{sectionsJa.newSection}</Text>
      <PodGroupCreate testID="pod-groups-create" groups={props.groups} onCreate={props.onCreate} />
    </PodSheet>
  )
}

function createStyles(theme: PodTheme) {
  return StyleSheet.create({
    intro: { fontSize: 13.5, lineHeight: 20, color: theme.ink2, paddingHorizontal: 10 },
    heading: { fontSize: 13, color: theme.ink3, paddingHorizontal: 10, paddingTop: 14 },
    // The count wraps under a long name (a narrow screen, large text) instead of cutting it short.
    rowBody: {
      flex: 1,
      minWidth: 0,
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'baseline',
      columnGap: 8
    },
    rowName: { flexShrink: 1, fontSize: 15.5, color: theme.ink },
    rowCount: { flexShrink: 0, fontSize: 12.5, color: theme.ink3, fontVariant: ['tabular-nums'] },
    button: {
      width: BUTTON,
      height: BUTTON,
      borderRadius: BUTTON / 2,
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0
    },
    buttonPressed: { backgroundColor: theme.surfaceHover },
    editing: {
      gap: 8,
      marginVertical: 4,
      padding: 8,
      borderRadius: 18,
      backgroundColor: theme.surfaceSoft
    },
    line: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    field: {
      flex: 1,
      minWidth: 0,
      minHeight: 44,
      borderRadius: 22,
      paddingHorizontal: 14,
      justifyContent: 'center',
      backgroundColor: theme.surface,
      borderWidth: 1,
      borderColor: theme.borderStrong
    },
    input: {
      minHeight: 42,
      color: theme.ink,
      fontSize: 15.5,
      paddingVertical: 0,
      outlineStyle: 'solid',
      outlineWidth: 0
    },
    problem: { fontSize: 12.5, color: theme.statusAccent, paddingHorizontal: 8 },
    delete: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'flex-start',
      gap: 8,
      minHeight: 40,
      paddingHorizontal: 8
    },
    deleteText: { fontSize: 14, color: theme.statusAccent },
    confirmText: { flex: 1, minWidth: 0, fontSize: 13, lineHeight: 18, color: theme.ink2 },
    confirm: {
      minHeight: 40,
      borderRadius: 20,
      paddingHorizontal: 16,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.accent,
      flexShrink: 0
    },
    confirmLabel: { fontSize: 14, fontWeight: '600', color: theme.onAccent }
  })
}
