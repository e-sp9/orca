// PodChat's sheets: switch or start a chat, the host this phone talks to (with the theme and a
// list refresh, which the list's own corner button opens), and the near full-screen viewers for an
// inline HTML document and a host image. Every row carries a small icon; the chat's own menu is the
// popover under its … button (PodChatMenu), not a sheet.
import { Image, StyleSheet, Text } from 'react-native'
import type {
  PodBot,
  PodHostLink,
  PodThread,
  PodVisualMessage,
  PodVisualRead
} from '../core/pod-chat-model'
import { podRelativeTime } from '../core/pod-bot-list'
import {
  podHostPathLabel,
  podHostStateLabel,
  podPreviewLine,
  podThemeChoice,
  type PodThemeChoice
} from '../core/pod-bot-profile'
import { DesktopIcon, ImageIcon, QrIcon } from './PodIcons'
import {
  ChatIcon,
  ComposeIcon,
  HomeIcon,
  ProfileIcon,
  PulseIcon,
  RefreshIcon,
  RouteIcon,
  ThemeIcon
} from './PodMenuIcons'
import { PodThemeSegments, usePodStackedControl } from './PodSettingsGroup'
import { PodSheet, PodSheetRow } from './PodSheet'
import { PodVisualFrame } from './PodVisualFrame'
import { usePodTheme, type PodThemeMode } from './pod-theme'

export type PodChatSheet =
  | { kind: 'threads' }
  | { kind: 'host' }
  | { kind: 'attach' }
  | {
      kind: 'visual'
      chatId: string
      visual: PodVisualMessage
      request: number
      read: PodVisualRead | null
    }
  | { kind: 'image'; uri: string; name: string }

export function PodChatSheets(props: {
  sheet: PodChatSheet
  bot: PodBot | null
  /** The chat open now, marked in the chat list. */
  chatId: string | null
  threads: readonly PodThread[]
  host: PodHostLink
  mode: PodThemeMode
  /** The theme follows the system's Light / Dark (nothing picked for PodChat). */
  followingSystem: boolean
  now: number
  bottomInset: number
  onClose: () => void
  onPickThread: (chatId: string) => void
  onNewThread: () => void
  onOpenProfile: () => void
  onTheme: (choice: PodThemeChoice) => void
  onRefresh: () => void
  onRepair: () => void
}) {
  const theme = usePodTheme()
  const stacked = usePodStackedControl()
  const { sheet, bot, threads, host, now, bottomInset } = props
  return (
    <>
      {sheet.kind === 'threads' && bot ? (
        <PodSheet
          title={`${bot.name} のチャット`}
          onClose={props.onClose}
          bottomInset={bottomInset}
          testID="pod-sheet-threads"
          footer={
            <>
              <PodSheetRow
                icon={(color) => <ComposeIcon color={color} size={18} />}
                label="新しいチャットを始める"
                onPress={props.onNewThread}
                testID="pod-thread-new"
              />
              <PodSheetRow
                icon={(color) => <ProfileIcon color={color} size={18} />}
                label="プロフィールを表示"
                onPress={props.onOpenProfile}
                testID="pod-thread-profile"
              />
            </>
          }
        >
          {threads.map((each) => (
            <PodSheetRow
              key={each.chatId}
              testID={`pod-thread-${each.chatId}`}
              icon={(color) =>
                each.home ? (
                  <HomeIcon color={color} size={18} />
                ) : (
                  <ChatIcon color={color} size={18} />
                )
              }
              label={each.home ? 'Home' : each.title}
              detail={podPreviewLine(each.preview)}
              current={each.chatId === props.chatId}
              trailingAccent={each.live === 'needs-you'}
              trailing={
                each.live === 'needs-you'
                  ? '要確認'
                  : each.live === 'replying'
                    ? '返信中'
                    : podRelativeTime(each.lastActiveAt, now)
              }
              onPress={() => props.onPickThread(each.chatId)}
            />
          ))}
        </PodSheet>
      ) : null}

      {sheet.kind === 'host' ? (
        <PodSheet
          title="接続先と設定"
          onClose={props.onClose}
          bottomInset={bottomInset}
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
            onPress={props.onRefresh}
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

      {sheet.kind === 'attach' ? (
        <PodSheet title="添付" onClose={props.onClose} bottomInset={bottomInset}>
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
          testID="pod-sheet-image"
        >
          <Image source={{ uri: sheet.uri }} style={styles.image} resizeMode="contain" />
        </PodSheet>
      ) : null}
    </>
  )
}

const styles = StyleSheet.create({
  sheetNotice: { fontSize: 13, textAlign: 'center', paddingVertical: 24 },
  image: { flex: 1, width: '100%' }
})
