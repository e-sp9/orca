// PodChat's sheets: switch or start a chat, the host this phone talks to (with the theme and a
// list refresh, which the list's own corner button opens), the host's AI usage, and the near
// full-screen viewers for an inline HTML document and a host image. Every row carries a small icon; the chat's own menu is the
// popover under its … button (PodChatMenu), not a sheet.

import { chatJa } from '../locales/pod-chat-ja'
import type { PodNotifyControls } from './use-pod-alerts'
import { PodHealthConnectSection } from './PodHealthConnectSection'
import { PodNotifySettings } from './PodNotifySettings'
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
import type { PodFocusTarget } from './PodOverlay'
import { DesktopIcon, ImageIcon, QrIcon } from './PodIcons'
import { PulseIcon, RefreshIcon, RouteIcon, ThemeIcon } from './PodMenuIcons'
import { PodThemeSegments, usePodStackedControl } from './PodSettingsGroup'
import { PodSheet, PodSheetRow } from './PodSheet'
import { PodUsageSheet } from './PodUsageSheet'
import type { PodImagePreview } from './PodHostImage'
import { PodFullImage, PodVisualFrame } from './PodVisualFrame'
import type { PodNewSheetKind } from './pod-new-sheet'
import type { PodOrganizeSheet } from './pod-organize-sheet'
import type { PodThemeMode } from './pod-theme'

import type { PodThreadChanges } from './use-pod-thread-list'
import type { PodUsageState } from '../core/pod-usage-model'
import type { PodUsageSheetSwitch } from './use-pod-usage-accounts'

type NeedsSheet = { kind: 'needs-elsewhere'; botId: string; itemUid?: string }
export type PodChatSheet =
  | NeedsSheet
  | { kind: 'threads'; botId: string }
  | { kind: 'host' }
  | { kind: 'notifications' }
  | { kind: 'usage' }
  | { kind: 'attach' }
  | {
      kind: 'visual'
      back?: NeedsSheet
      workspaceId: string | null
      chatId: string
      visual: PodVisualMessage
      request: number
      read: PodVisualRead | null
    }
  | ({ kind: 'image'; back?: NeedsSheet } & PodImagePreview)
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
  notifications?: PodNotifyControls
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
  onRetryVisual: () => void
  onElsewhere: (botId: string) => void
  onBackNeeds: (sheet: NeedsSheet) => void
  sharedThreads?: PodThreadHistoryData
  readThreads?: PodChatFacade['listThreads']
  /** This phone's hidden and kept chats of the sheet's bot. */
  marks: PodThreadMarks
  changes: PodThreadChanges
  onPickThread: (thread: PodThread, shelf: PodThreadShelf) => void
  onNewThread: () => void
  onThreadActions: (
    thread: PodThread,
    shelf: PodThreadShelf,
    origin: PodFocusTarget,
    counts: PodThreadHistoryData['counts']
  ) => void
  onHideMany: (threads: readonly PodThread[]) => void
  onTheme: (choice: PodThemeChoice) => void
  onRefresh: () => void
  onRepair: () => void
  usage?: PodUsageSheetData | null
}) {
  const stacked = usePodStackedControl()
  const { sheet, bot, host, bottomInset } = props
  return (
    <>
      {sheet.kind === 'threads' && bot ? (
        <PodThreadHistory {...props} bot={bot} key={bot.id} />
      ) : null}

      {sheet.kind === 'notifications' && props.notifications ? (
        <PodSheet
          title={chatJa.notifications}
          expanded={props.notifications.settings.enabled}
          onClose={props.onClose}
          bottomInset={bottomInset}
          topInset={props.topInset}
          origin={props.origin}
          testID="pod-sheet-notifications"
        >
          <PodNotifySettings controls={props.notifications} onClose={props.onClose} />
        </PodSheet>
      ) : null}
      {sheet.kind === 'host' ? (
        <PodSheet
          title={chatJa.hostSettings}
          expanded={props.notifications?.settings.enabled}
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
            label={chatJa.route}
            trailing={podHostPathLabel(host.path)}
          />
          <PodSheetRow
            icon={(color) => <PulseIcon color={color} size={18} />}
            label={chatJa.state}
            trailing={podHostStateLabel(host.state)}
          />
          <PodSheetRow
            icon={(color) => <ThemeIcon color={color} size={18} />}
            label={chatJa.appearance}
            stacked={stacked}
            control={
              <PodThemeSegments
                testID="pod-host-theme"
                choice={podThemeChoice(props.mode, props.followingSystem)}
                onChoice={props.onTheme}
              />
            }
          />
          {props.notifications ? (
            <PodNotifySettings controls={props.notifications} onClose={props.onClose} />
          ) : null}
          <PodHealthConnectSection />
          <PodSheetRow
            icon={(color) => <RefreshIcon color={color} size={18} />}
            label={chatJa.refresh}
            onPress={() => {
              props.onRefresh()
              props.onClose()
            }}
            testID="pod-host-refresh"
          />
          <PodSheetRow
            icon={(color) => <QrIcon color={color} size={17} />}
            label={chatJa.pairAgain}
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
          title={chatJa.attach}
          onClose={props.onClose}
          bottomInset={bottomInset}
          topInset={props.topInset}
          origin={props.origin}
        >
          <PodSheetRow
            icon={(color) => <ImageIcon color={color} size={18} />}
            label={chatJa.noPhotoPicker}
            detail="アプリ版では端末の写真・スクショを選べます"
          />
        </PodSheet>
      ) : null}

      {sheet.kind === 'visual' ? (
        <PodSheet
          full
          onBack={sheet.back ? () => sheet.back && props.onBackNeeds(sheet.back) : undefined}
          title={sheet.visual.title ?? sheet.visual.file}
          onClose={props.onClose}
          bottomInset={bottomInset}
          topInset={props.topInset}
          origin={props.origin}
          testID="pod-sheet-visual"
        >
          <PodVisualFrame
            key={sheet.request}
            read={sheet.read}
            mode={props.mode}
            onRetry={props.onRetryVisual}
          />
        </PodSheet>
      ) : null}

      {sheet.kind === 'image' ? (
        <PodSheet
          full
          onBack={sheet.back ? () => sheet.back && props.onBackNeeds(sheet.back) : undefined}
          title={sheet.name}
          onClose={props.onClose}
          bottomInset={bottomInset}
          topInset={props.topInset}
          origin={props.origin}
          testID="pod-sheet-image"
        >
          <PodFullImage {...sheet} />
        </PodSheet>
      ) : null}
    </>
  )
}
