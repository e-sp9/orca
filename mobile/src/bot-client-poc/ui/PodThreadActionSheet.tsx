// What a long press on a chat opens (a quick bar tab, a row of the chat sheet, or its ⋯; the chat's
// own menu too): the chat's title, state and last line, then what can be done to it. Close its tab
// (the conversation stays in the history), hide it on this phone (undone from the toast or the
// sheet's 非表示 filter), or delete it on the host. Delete asks once more in place, so it takes two
// taps and says it can't be undone. Home is the bot's main conversation: its sheet says so and
// leads to a new chat or the history instead.
import { threadsJa } from '../locales/pod-threads-ja'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native'
import { podRelativeTime } from '../core/pod-bot-list'
import type { PodBot, PodThread, PodThreadDeletion } from '../core/pod-chat-model'
import {
  podThreadIsTerminalRun,
  podThreadOffersDelete,
  podThreadPastBadge,
  type PodThreadShelf
} from '../core/pod-thread-shelves'
import { podThreadTitle } from '../core/pod-thread-switch'
import { podThreadWorkerNotice, podThreadWorkers } from '../core/pod-workers'
import { ComposeIcon, SwitchIcon } from './PodMenuIcons'
import { TrashIcon } from './PodOrganizeIcons'
import { podFocus, type PodFocusTarget, type PodView } from './PodOverlay'
import { PodSheet, PodSheetRow } from './PodSheet'
import { HideIcon, ShowIcon, TabCloseIcon } from './PodThreadIcons'
import { POD_MIN_TAP_TARGET, usePodTheme, type PodTheme } from './pod-theme'

export type PodThreadActionTarget = {
  botId: string
  thread: PodThread
  shelf: PodThreadShelf
  /** Its tab can be closed: a desktop tab, or one this phone keeps open. */
  closable: boolean
}

const DELETION_PROBLEM: Record<Exclude<PodThreadDeletion, 'available'>, string> = {
  unsupported: '接続先はスマホからの削除に対応していません。この端末の一覧からは隠せます',
  offline: 'デスクトップに接続していないため削除できません。一覧から非表示にはできます'
}

export function PodThreadActionSheet(props: {
  bot: PodBot
  target: PodThreadActionTarget
  needs: number
  itemNeeds?: number
  now: number
  /** Whether the host takes a delete now; null where it never does (no delete is offered). */
  deletion: PodThreadDeletion | null
  creatingThread: boolean
  topInset: number
  bottomInset: number
  origin: PodFocusTarget
  onClose: () => void
  onCloseTab: () => Promise<void>
  onHide: () => void
  onUnhide: () => void
  /** Resolves to what to say when the chat is still there (refused, failed), null once gone. */
  onDelete: () => Promise<string | null>
  onNewThread: () => void
  onOpenHistory: () => void
}) {
  const theme = usePodTheme()
  const styles = useMemo(() => sheetStyles(theme), [theme])
  const { thread, shelf } = props.target
  const [confirming, setConfirming] = useState(false)
  const pendingToggleFocus = useRef(false)
  const toggleButton = useRef<PodView>(null)
  const toggleButtonRef = Platform.OS === 'web' ? toggleButton : undefined
  useLayoutEffect(() => {
    if (pendingToggleFocus.current) {
      pendingToggleFocus.current = false
      podFocus(toggleButton.current)
    }
  }, [confirming])
  const toggleConfirmation = (next: boolean) => {
    pendingToggleFocus.current = Platform.OS === 'web'
    setConfirming(next)
  }
  const [deleting, setDeleting] = useState(false)
  const [closingTab, setClosingTab] = useState(false)
  const busy = deleting || closingTab
  const deleteDisabled = busy || props.deletion !== 'available'
  const deletionProblem =
    props.deletion && props.deletion !== 'available' ? DELETION_PROBLEM[props.deletion] : null
  const [problem, setProblem] = useState<string | null>(null)
  const terminal = podThreadIsTerminalRun(thread)
  const offersDelete = props.deletion !== null && podThreadOffersDelete(thread)
  const time = podRelativeTime(thread.lastActiveAt, props.now)
  const workers = podThreadWorkers(thread)
  const workerNotice = podThreadWorkerNotice(workers)
  const state = [
    thread.home ? 'メインの会話' : shelf === 'open' ? '開いているチャット' : null,
    podThreadPastBadge(thread, shelf),
    props.needs > 0 ? `Needs you ${props.needs}` : null,
    thread.live === 'replying' ? '実行中' : null,
    time || null
  ].filter((part) => part !== null)
  const deleteDetail =
    deletionProblem ??
    (workerNotice
      ? 'ワーカーが終わるまでは削除できない場合があります'
      : '接続先のデスクトップからも削除します')
  // While a delete is out the sheet stays: the chat may still be there.
  const close = () => {
    if (!busy) {
      props.onClose()
    }
  }
  const closeTab = async () => {
    setClosingTab(true)
    try {
      await props.onCloseTab()
    } finally {
      setClosingTab(false)
    }
  }
  const remove = async () => {
    if (deleteDisabled) {
      return
    }
    setDeleting(true)
    setProblem(null)
    const failure = await props.onDelete()
    setDeleting(false)
    if (failure !== null) {
      setConfirming(false)
      setProblem(failure)
    }
  }
  return (
    <PodSheet
      title={podThreadTitle(thread)}
      onClose={close}
      topInset={props.topInset}
      bottomInset={props.bottomInset}
      origin={props.origin}
      testID="pod-sheet-thread-actions"
    >
      <View style={styles.about} testID="pod-thread-actions-about">
        <Text style={styles.state}>{state.join(' · ')}</Text>
        {thread.preview ? (
          <Text numberOfLines={2} style={styles.preview}>
            {thread.preview}
          </Text>
        ) : null}
      </View>
      {workerNotice ? (
        <View
          style={styles.workers}
          testID="pod-thread-actions-workers"
          accessible
          accessibilityLabel={[workerNotice, workers.lead?.title].filter(Boolean).join('、')}
        >
          <View
            style={[
              styles.workerDot,
              { backgroundColor: workers.active > 0 ? theme.online : theme.ink3 }
            ]}
          />
          <View style={styles.workerBody}>
            <Text style={styles.workerHead}>{workerNotice}</Text>
            {workers.lead?.title ? (
              <Text numberOfLines={2} style={styles.workerTask}>
                {workers.lead.title}
              </Text>
            ) : null}
          </View>
        </View>
      ) : null}
      {thread.home ? (
        <>
          <Text style={styles.notice} testID="pod-thread-actions-home">
            {threadsJa.homeNote(props.bot.name)}
          </Text>
          <PodSheetRow
            testID="pod-thread-actions-new"
            icon={(color) => <ComposeIcon color={color} size={18} />}
            label={threadsJa.newChat}
            disabled={props.creatingThread}
            onPress={props.onNewThread}
          />
          <PodSheetRow
            testID="pod-thread-actions-history"
            icon={(color) => <SwitchIcon color={color} size={18} />}
            label={threadsJa.organize}
            onPress={props.onOpenHistory}
          />
        </>
      ) : (
        <>
          {terminal ? <Text style={styles.notice}>{threadsJa.terminal}</Text> : null}
          {shelf === 'open' && props.target.closable ? (
            <PodSheetRow
              testID="pod-thread-actions-close-tab"
              icon={(color) => <TabCloseIcon color={color} size={18} />}
              label={threadsJa.close}
              detail="会話はチャット一覧に残ります"
              disabled={busy}
              onPress={() => void closeTab()}
            />
          ) : null}
          {shelf === 'hidden' ? (
            <PodSheetRow
              testID="pod-thread-actions-unhide"
              icon={(color) => <ShowIcon color={color} size={18} />}
              label={threadsJa.reopen}
              detail="もとの一覧に戻します"
              disabled={busy}
              onPress={props.onUnhide}
            />
          ) : (
            <PodSheetRow
              testID="pod-thread-actions-hide"
              icon={(color) => <HideIcon color={color} size={18} />}
              label={threadsJa.hide}
              multiline
              detail={props.needs ? threadsJa.hideNeeds : 'この端末だけで隠します。あとで戻せます'}
              disabled={busy}
              onPress={props.onHide}
            />
          )}
          {offersDelete && !confirming ? (
            <Pressable
              ref={toggleButtonRef}
              testID="pod-thread-actions-delete"
              accessibilityRole="button"
              accessibilityState={{ disabled: deleteDisabled }}
              disabled={deleteDisabled}
              onPress={() => {
                setProblem(null)
                toggleConfirmation(true)
              }}
              style={({ pressed }) => [
                styles.delete,
                pressed && { backgroundColor: theme.surfaceSoft },
                deleteDisabled && styles.dimmed
              ]}
            >
              <View style={styles.deleteIcon}>
                <TrashIcon color={theme.danger} size={18} />
              </View>
              <View style={styles.deleteBody}>
                <Text style={styles.deleteLabel}>{threadsJa.deleteChat}</Text>
                <Text style={styles.deleteDetail}>{deleteDetail}</Text>
              </View>
            </Pressable>
          ) : null}
          {offersDelete && confirming ? (
            <View style={styles.confirmBox} testID="pod-thread-actions-confirm">
              <Text style={styles.confirmText}>
                {deletionProblem ??
                  threadsJa.confirmDelete(
                    props.bot.name,
                    workerNotice,
                    props.itemNeeds ?? props.needs
                  )}
              </Text>
              <View style={styles.confirmRow}>
                <Pressable
                  ref={toggleButtonRef}
                  testID="pod-thread-actions-cancel"
                  accessibilityRole="button"
                  disabled={deleting}
                  onPress={() => toggleConfirmation(false)}
                  style={[styles.cancel, deleting && styles.dimmed]}
                >
                  <Text style={styles.cancelLabel}>{threadsJa.cancel}</Text>
                </Pressable>
                <Pressable
                  testID="pod-thread-actions-delete-confirm"
                  accessibilityRole="button"
                  accessibilityState={{ busy: deleting, disabled: deleteDisabled }}
                  disabled={deleteDisabled}
                  onPress={() => void remove()}
                  style={[styles.confirm, deleteDisabled && styles.dimmed]}
                >
                  <Text style={styles.confirmLabel}>
                    {deleting ? threadsJa.deleting : threadsJa.confirm}
                  </Text>
                </Pressable>
              </View>
            </View>
          ) : null}
          {problem ? (
            <Text
              accessibilityLiveRegion="polite"
              style={styles.problem}
              testID="pod-thread-actions-problem"
            >
              {problem}
            </Text>
          ) : null}
        </>
      )}
    </PodSheet>
  )
}

function sheetStyles(theme: PodTheme) {
  return StyleSheet.create({
    about: { paddingHorizontal: 10, paddingTop: 2, paddingBottom: 10, gap: 4 },
    workers: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 10,
      marginHorizontal: 4,
      marginBottom: 8,
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderRadius: 14,
      backgroundColor: theme.surfaceSoft
    },
    workerDot: { width: 8, height: 8, borderRadius: 4, marginTop: 6 },
    workerBody: { flex: 1, minWidth: 0, gap: 2 },
    workerHead: { fontSize: 13.5, lineHeight: 19, fontWeight: '600', color: theme.ink },
    workerTask: { fontSize: 12.5, lineHeight: 17, color: theme.ink2 },
    state: { fontSize: 12.5, color: theme.ink3 },
    preview: { fontSize: 14, lineHeight: 20, color: theme.ink2 },
    notice: {
      fontSize: 13,
      lineHeight: 19,
      color: theme.ink2,
      paddingHorizontal: 10,
      paddingBottom: 8
    },
    delete: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      minHeight: POD_MIN_TAP_TARGET + 6,
      paddingHorizontal: 10,
      paddingVertical: 8,
      borderRadius: 16
    },
    deleteIcon: {
      width: 36,
      height: 36,
      borderRadius: 18,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.surfaceSoft
    },
    deleteBody: { flex: 1, minWidth: 0 },
    deleteLabel: { fontSize: 15.5, color: theme.danger, fontWeight: '600' },
    deleteDetail: { fontSize: 12.5, marginTop: 2, color: theme.ink3 },
    dimmed: { opacity: 0.45 },
    confirmBox: {
      marginTop: 4,
      marginHorizontal: 4,
      padding: 12,
      gap: 10,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: theme.danger
    },
    confirmText: { fontSize: 13.5, lineHeight: 19, color: theme.ink },
    confirmRow: { flexDirection: 'row', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' },
    cancel: {
      minHeight: POD_MIN_TAP_TARGET,
      borderRadius: 22,
      paddingHorizontal: 16,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.surfaceSoft
    },
    cancelLabel: { fontSize: 14, fontWeight: '600', color: theme.ink },
    confirm: {
      minHeight: POD_MIN_TAP_TARGET,
      borderRadius: 22,
      paddingHorizontal: 16,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.danger
    },
    confirmLabel: { fontSize: 14, fontWeight: '700', color: theme.onDanger },
    problem: {
      fontSize: 13,
      lineHeight: 18,
      color: theme.danger,
      paddingHorizontal: 10,
      paddingTop: 8
    }
  })
}
