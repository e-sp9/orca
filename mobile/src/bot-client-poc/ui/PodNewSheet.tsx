// The 新規作成 sheet the talk list's ＋ opens. Nothing is made by opening it: its top half starts a
// new chat with the bot whose face is tapped (pins first, then the most recent; すべて見る lists
// every bot), its bottom half makes or tidies the sections the list is sorted into. While the bots
// load, fail to load, are none, or the host is away, the faces' place says so; sections are this
// phone's own and stay usable.
import { listJa } from '../locales/pod-list-ja'
import { useMemo } from 'react'
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { POD_GROUP_MAX, type PodBotGroups } from '../core/pod-bot-groups'
import type { PodBot, PodGlyph } from '../core/pod-chat-model'
import { podNewChatFaces } from '../core/pod-new-menu'
import type { PodReadFailure } from '../core/pod-read-recovery'
import { PodGroupStorageNotice, type PodGroupStorage } from './PodGroupStorageNotice'
import { PencilIcon } from './PodIcons'
import { ChevronRightIcon } from './PodMenuIcons'
import { PodNewChatFaces } from './PodNewChatFaces'
import { SectionAddIcon } from './PodOrganizeIcons'
import type { PodFocusTarget } from './PodOverlay'
import { PodSheet, PodSheetRow, podSheetBodyWidth } from './PodSheet'
import { POD_MIN_TAP_TARGET, usePodTheme, type PodTheme } from './pod-theme'
import { POD_NEW_CHAT_OFFLINE } from '../core/pod-thread-start-failure'

export type PodNewBots = {
  bots: readonly PodBot[]
  pinnedIds: readonly string[]
  pinsReady: boolean
  glyphOf: (bot: PodBot) => PodGlyph
  loading: boolean
  loaded: boolean
  error: PodReadFailure | null
  onRetry: () => void
  connected: boolean
  creatingBotId: string | null
  onStart: (botId: string) => void
}

type SheetFrame = {
  bottomInset: number
  topInset: number
  origin: PodFocusTarget
  onClose: () => void
}

/** What the faces' place shows: the faces, or why there are none to tap yet. */
export function podNewFacesState(
  input: Pick<PodNewBots, 'bots' | 'pinsReady' | 'loading' | 'loaded' | 'error'>
): 'faces' | 'loading' | 'failed' | 'none' {
  if (input.bots.length > 0) {
    // Until the pins are read the order could change under a finger.
    return input.pinsReady ? 'faces' : 'loading'
  }
  if (input.error !== null && !input.loading) {
    return 'failed'
  }
  return input.loading || !input.loaded || !input.pinsReady ? 'loading' : 'none'
}

export function PodNewSheet(
  props: SheetFrame & {
    data: PodNewBots
    groups: PodBotGroups
    groupStorage: PodGroupStorage
    onPickAll: () => void
    onCreateSection: () => void
    onManageSections: () => void
  }
) {
  const theme = usePodTheme()
  const styles = useMemo(() => createStyles(theme), [theme])
  const { width } = useWindowDimensions()
  const { data } = props
  const state = podNewFacesState(data)
  const { faces, more } = useMemo(
    () => podNewChatFaces(data.bots, data.pinnedIds),
    [data.bots, data.pinnedIds]
  )
  const busy = data.creatingBotId !== null
  const sectionCount = props.groups.groups.length
  const full = sectionCount >= POD_GROUP_MAX
  const pinnedShown = faces.some((face) => face.pinned)
  return (
    <PodSheet
      title={listJa.create}
      testID="pod-sheet-new"
      bottomInset={props.bottomInset}
      topInset={props.topInset}
      origin={props.origin}
      onClose={props.onClose}
    >
      <View style={styles.head}>
        <View style={styles.headText}>
          <Text accessibilityRole="header" style={styles.heading}>
            {listJa.newChat}
          </Text>
          <Text testID="pod-new-chat-note" style={styles.note}>
            {data.connected ? listJa.chooseRecipient : POD_NEW_CHAT_OFFLINE}
          </Text>
        </View>
        {state === 'faces' && data.bots.length > 1 ? (
          <Pressable
            testID="pod-new-all"
            accessibilityRole="button"
            accessibilityLabel={listJa.chooseBot}
            accessibilityState={{ disabled: busy }}
            disabled={busy}
            hitSlop={4}
            onPress={props.onPickAll}
            style={({ pressed }) => [
              styles.all,
              pressed && { backgroundColor: theme.surfaceSoft },
              busy && styles.waiting
            ]}
          >
            <Text style={styles.allText}>{listJa.showAll}</Text>
            <ChevronRightIcon color={theme.ink2} size={14} />
          </Pressable>
        ) : null}
      </View>

      {state === 'faces' ? (
        <>
          <PodNewChatFaces
            faces={faces}
            more={more}
            bodyWidth={podSheetBodyWidth(width)}
            glyphOf={data.glyphOf}
            creatingBotId={data.creatingBotId}
            disabled={!data.connected}
            onStart={data.onStart}
            onAll={props.onPickAll}
          />
          {!pinnedShown ? (
            <Text testID="pod-new-pin-hint" style={styles.hint}>
              {listJa.pinTip}
            </Text>
          ) : null}
        </>
      ) : state === 'loading' ? (
        <Text testID="pod-new-loading" style={styles.notice}>
          {listJa.loading}
        </Text>
      ) : state === 'failed' ? (
        <View style={styles.failed} testID="pod-new-failed">
          <Text style={styles.notice}>{listJa.loadFailed}</Text>
          <Pressable
            testID="pod-new-retry"
            accessibilityRole="button"
            onPress={data.onRetry}
            style={({ pressed }) => [styles.retry, pressed && styles.retryPressed]}
          >
            <Text style={styles.retryText}>{listJa.reload}</Text>
          </Pressable>
        </View>
      ) : (
        <Text testID="pod-new-none" style={styles.notice}>
          {listJa.emptyHost}
        </Text>
      )}

      <View style={styles.rule} />
      <PodGroupStorageNotice storage={props.groupStorage} />
      <PodSheetRow
        testID="pod-new-section-create"
        icon={(color) => <SectionAddIcon color={color} size={19} />}
        label={listJa.createSection}
        detail={
          full
            ? `${POD_GROUP_MAX} 個まで作れます。整理から減らせます`
            : sectionCount === 0
              ? '「仕事」「個人開発」のように Bot を分けます'
              : null
        }
        multiline
        // At the limit the detail says the count, and the label keeps its line at 135% text.
        trailing={sectionCount > 0 && !full ? `${sectionCount} / ${POD_GROUP_MAX}` : null}
        disabled={full || !props.groupStorage.groupsReady}
        onPress={props.onCreateSection}
      />
      {sectionCount > 0 ? (
        <PodSheetRow
          testID="pod-new-section-manage"
          icon={(color) => <PencilIcon color={color} size={15} />}
          label={listJa.manageSections}
          control={<ChevronRightIcon color={theme.ink3} size={16} />}
          disabled={!props.groupStorage.groupsReady}
          onPress={props.onManageSections}
        />
      ) : null}
    </PodSheet>
  )
}

function createStyles(theme: PodTheme) {
  return StyleSheet.create({
    head: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingLeft: 10,
      paddingTop: 2
    },
    headText: { flex: 1, minWidth: 0, gap: 2 },
    heading: { fontSize: 15, fontWeight: '600', color: theme.ink },
    note: { fontSize: 12.5, color: theme.ink3 },
    all: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 2,
      minHeight: POD_MIN_TAP_TARGET,
      paddingLeft: 12,
      paddingRight: 8,
      borderRadius: POD_MIN_TAP_TARGET / 2,
      flexShrink: 0
    },
    allText: { fontSize: 13.5, fontWeight: '500', color: theme.ink2 },
    waiting: { opacity: 0.4 },
    hint: { fontSize: 12.5, color: theme.ink3, paddingHorizontal: 10, paddingBottom: 4 },
    notice: {
      fontSize: 13.5,
      lineHeight: 20,
      color: theme.ink3,
      paddingHorizontal: 10,
      paddingVertical: 16
    },
    failed: { alignItems: 'flex-start', paddingBottom: 8 },
    retry: {
      minHeight: POD_MIN_TAP_TARGET,
      marginLeft: 6,
      paddingHorizontal: 18,
      borderRadius: POD_MIN_TAP_TARGET / 2,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.pillButton
    },
    retryPressed: { opacity: 0.8 },
    retryText: { fontSize: 14, fontWeight: '600', color: theme.pillButtonText },
    rule: {
      height: StyleSheet.hairlineWidth * 2,
      backgroundColor: theme.border,
      marginHorizontal: 10,
      marginTop: 6,
      marginBottom: 6
    }
  })
}
