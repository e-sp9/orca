// PodChat's sheets: switch or start a chat, the host this phone talks to (with the theme and a
// list refresh, which the list's own corner button opens), the host's AI usage, and the near
// full-screen viewers for an inline HTML document and a host image. Every row carries a small icon; the chat's own menu is the
// popover under its … button (PodChatMenu), not a sheet.
import { StyleSheet, Text } from 'react-native'
import type { PodChatFacade } from '../core/pod-chat-facade'
import type {
  PodBot,
  PodHostLink,
  PodThread,
  PodVisualMessage,
  PodVisualRead
} from '../core/pod-chat-model'
import {
  podHostPathLabel,
  podHostStateLabel,
  podThemeChoice,
  type PodThemeChoice
} from '../core/pod-bot-profile'
import type { PodThreadMarks, PodThreadShelf } from '../core/pod-thread-shelves'
import { PodThreadHistory, type PodThreadHistoryData } from './PodThreadHistory'
import { PodImageFrame } from './PodHostImage'
import type { PodFocusTarget } from './PodOverlay'
import { DesktopIcon, ImageIcon, QrIcon } from './PodIcons'
import { PulseIcon, RefreshIcon, RouteIcon, ThemeIcon } from './PodMenuIcons'
import { PodThemeSegments, usePodStackedControl } from './PodSettingsGroup'
import { PodSheet, PodSheetRow } from './PodSheet'
import { PodUsageSheet } from './PodUsageSheet'
import { PodVisualFrame } from './PodVisualFrame'
import type { PodNewSheetKind } from './pod-new-sheet'
import type { PodOrganizeSheet } from './pod-organize-sheet'
import { usePodTheme, type PodThemeMode } from './pod-theme'

import type { PodThreadChanges } from './use-pod-thread-list'
import type { PodUsageState } from '../core/pod-usage-model'
import type { PodUsageSheetSwitch } from './use-pod-usage-accounts'

export type PodChatSheet =
  | { kind: 'threads'; botId: string }
  | { kind: 'host' }
  | { kind: 'usage' }
  | { kind: 'attach' }
  | {
      kind: 'visual'
      chatId: string
      visual: PodVisualMessage
      request: number
      read: PodVisualRead | null
    }
  | { kind: 'image'; uri: string; name: string }
  | PodNewSheetKind
  | PodOrganizeSheet

/** What the usage sheet shows and does, from the shell's usePodUsage. */
export type PodUsageSheetData = {
  state: PodUsageState
  connected: boolean
  onRefresh: () => void
  onClose: () => void
  /** Absent where the host takes no switch of logins from this phone. */
  onSwitch?: PodUsageSheetSwitch
}

export function PodChatSheets(props: {
  sheet: PodChatSheet
  bot: PodBot | null
  /** The chat open now, marked in the chat list. */
  chatId: string | null
  facade: PodChatFacade
  host: PodHostLink
  mode: PodThemeMode
  /** The theme follows the system's Light / Dark (nothing picked for PodChat). */
  followingSystem: boolean
  now: number
  bottomInset: number
  topInset: number
  origin: PodFocusTarget
  creatingThread: boolean
  onClose: () => void
  sharedThreads?: PodThreadHistoryData
  readThreads?: PodChatFacade['listThreads']
  /** This phone's hidden and kept chats of the sheet's bot. */
  marks: PodThreadMarks
  changes: PodThreadChanges
  onPickThread: (thread: PodThread, shelf: PodThreadShelf) => void
  onNewThread: () => void
  onThreadActions: (thread: PodThread, shelf: PodThreadShelf, origin: PodFocusTarget) => void
  onHideMany: (threads: readonly PodThread[]) => void
  onTheme: (choice: PodThemeChoice) => void
  onRefresh: () => void
  onRepair: () => void
  usage?: PodUsageSheetData | null
}) {
  const theme = usePodTheme()
  const stacked = usePodStackedControl()
  const { sheet, bot, host, bottomInset } = props
  return (
    <>
      {sheet.kind === 'threads' && bot ? (
        <PodThreadHistory {...props} bot={bot} key={bot.id} />
      ) : null}

      {sheet.kind === 'host' ? (
        <PodSheet
          title="接続先と設定"
          onClose={props.onClose}
          bottomInset={bottomInset}
          topInset={props.topInset}
          origin={props.origin}
          testID="pod-sheet-host"
        >
          <PodSheetRow
            icon={(color) => <DesktopIcon color={color} size={18} />}
            label={host.name}
            detail={`ホスト ID: ${host.hostId}`}
          />
          <PodSheetRow
            icon={(color) => <RouteIcon color={color} size={18} />}
            label="接続経路"
            trailing={podHostPathLabel(host.path)}
          />
          <PodSheetRow
            icon={(color) => <PulseIcon color={color} size={18} />}
            label="状態"
            trailing={podHostStateLabel(host.state)}
          />
          <PodSheetRow
            icon={(color) => <ThemeIcon color={color} size={18} />}
            label="外観テーマ"
            stacked={stacked}
            control={
              <PodThemeSegments
                testID="pod-host-theme"
                choice={podThemeChoice(props.mode, props.followingSystem)}
                onChoice={props.onTheme}
              />
            }
          />
          <PodSheetRow
            icon={(color) => <RefreshIcon color={color} size={18} />}
            label="一覧を更新"
            onPress={() => {
              props.onRefresh()
              props.onClose()
            }}
            testID="pod-host-refresh"
          />
          <PodSheetRow
            icon={(color) => <QrIcon color={color} size={17} />}
            label="ペアリングをやり直す"
            onPress={props.onRepair}
            testID="pod-host-repair"
          />
        </PodSheet>
      ) : null}

      {sheet.kind === 'usage' && props.usage ? (
        <PodUsageSheet
          state={props.usage.state}
          connected={props.usage.connected}
          now={props.now}
          bottomInset={bottomInset}
          topInset={props.topInset}
          origin={props.origin}
          onClose={props.usage.onClose}
          onRefresh={props.usage.onRefresh}
          onSwitch={props.usage.onSwitch}
        />
      ) : null}

      {sheet.kind === 'attach' ? (
        <PodSheet
          title="添付"
          onClose={props.onClose}
          bottomInset={bottomInset}
          topInset={props.topInset}
          origin={props.origin}
        >
          <PodSheetRow
            icon={(color) => <ImageIcon color={color} size={18} />}
            label="この環境では写真ピッカーが未接続です"
            detail="アプリ版では端末の写真・スクショを選べます"
          />
        </PodSheet>
      ) : null}

      {sheet.kind === 'visual' ? (
        <PodSheet
          full
          title={sheet.visual.title ?? sheet.visual.file}
          onClose={props.onClose}
          bottomInset={bottomInset}
          topInset={props.topInset}
          origin={props.origin}
          testID="pod-sheet-visual"
        >
          {sheet.read === null ? (
            <Text style={[styles.sheetNotice, { color: theme.ink3 }]}>資料を読み込み中…</Text>
          ) : sheet.read.kind === 'ready' ? (
            <PodVisualFrame html={sheet.read.html} mode={props.mode} />
          ) : (
            <Text style={[styles.sheetNotice, { color: theme.ink3 }]}>
              {sheet.read.reason === 'refused'
                ? 'この資料はホストで開けませんでした'
                : 'ホストに接続できないため資料を開けません'}
            </Text>
          )}
        </PodSheet>
      ) : null}

      {sheet.kind === 'image' ? (
        <PodSheet
          full
          title={sheet.name}
          onClose={props.onClose}
          bottomInset={bottomInset}
          topInset={props.topInset}
          origin={props.origin}
          testID="pod-sheet-image"
        >
          <PodImageFrame key={sheet.uri} uri={sheet.uri} name={sheet.name} contain />
        </PodSheet>
      ) : null}
    </>
  )
}

const styles = StyleSheet.create({
  sheetNotice: { fontSize: 13, textAlign: 'center', paddingVertical: 24 }
})
