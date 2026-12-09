// PodChat's sheets: switch or start a chat, the … menu, the host this phone talks to (with the
// theme and a list refresh, which the list's own corner button opens), and the near full-screen
// viewers for an inline HTML document and a host image.
import { Image, StyleSheet, Text } from 'react-native'
import type {
  PodBot,
  PodHostLink,
  PodThread,
  PodVisualMessage,
  PodVisualRead
} from '../core/pod-chat-model'
import { podRelativeTime } from '../core/pod-bot-list'
import { PodSheet, PodSheetRow } from './PodSheet'
import { PodVisualFrame } from './PodVisualFrame'
import { usePodTheme, type PodThemeMode } from './pod-theme'

export type PodChatSheet =
  | { kind: 'threads' }
  | { kind: 'menu' }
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
  botPinned: boolean
  threads: readonly PodThread[]
  host: PodHostLink
  mode: PodThemeMode
  /** The theme follows the system's Light / Dark (nothing picked in the menu). */
  followingSystem: boolean
  now: number
  bottomInset: number
  onClose: () => void
  onPickThread: (chatId: string) => void
  onNewThread: () => void
  onToggleMode: () => void
  onFollowSystem: () => void
  onTogglePin: () => void
  onRefresh: () => void
  onRepair: () => void
}) {
  const theme = usePodTheme()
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
            <PodSheetRow
              label="新しいチャットを始める"
              onPress={props.onNewThread}
              testID="pod-thread-new"
            />
          }
        >
          {threads.map((each) => (
            <PodSheetRow
              key={each.chatId}
              testID={`pod-thread-${each.chatId}`}
              label={each.home ? 'Home' : each.title}
              detail={each.preview}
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

      {sheet.kind === 'menu' ? (
        <PodSheet
          title="メニュー"
          onClose={props.onClose}
          bottomInset={bottomInset}
          testID="pod-sheet-menu"
        >
          <ThemeRows {...props} testID="pod-menu-theme" />
          {bot ? (
            <PodSheetRow
              label={props.botPinned ? 'ピン留めを外す' : '上部にピン留め'}
              onPress={props.onTogglePin}
              testID="pod-menu-pin"
            />
          ) : null}
          <PodSheetRow label="新しいチャット" onPress={props.onNewThread} />
          <PodSheetRow label="一覧を更新" onPress={props.onRefresh} />
        </PodSheet>
      ) : null}

      {sheet.kind === 'host' ? (
        <PodSheet
          title="接続先と設定"
          onClose={props.onClose}
          bottomInset={bottomInset}
          testID="pod-sheet-host"
        >
          <PodSheetRow label={host.name} detail={`ホスト ID: ${host.hostId}`} />
          <PodSheetRow
            label="接続経路"
            trailing={
              host.path === 'relay'
                ? 'Relay（E2EE）'
                : host.path === 'direct'
                  ? 'Direct（LAN / Tailscale）'
                  : host.path === 'mock'
                    ? 'デモ（モック）'
                    : '不明'
            }
          />
          <PodSheetRow
            label="状態"
            trailing={
              host.state === 'connected'
                ? '接続中'
                : host.state === 'connecting'
                  ? '接続処理中'
                  : '切断'
            }
          />
          <ThemeRows {...props} testID="pod-host-theme" />
          <PodSheetRow label="一覧を更新" onPress={props.onRefresh} testID="pod-host-refresh" />
          <PodSheetRow label="ペアリングをやり直す" onPress={props.onRepair} />
        </PodSheet>
      ) : null}

      {sheet.kind === 'attach' ? (
        <PodSheet title="添付" onClose={props.onClose} bottomInset={bottomInset}>
          <PodSheetRow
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

/** Light / Dark, and back to the system's choice. */
function ThemeRows(props: {
  mode: PodThemeMode
  followingSystem: boolean
  onToggleMode: () => void
  onFollowSystem: () => void
  testID: string
}) {
  return (
    <>
      <PodSheetRow
        label={props.mode === 'light' ? 'ダークモードにする' : 'ライトモードにする'}
        onPress={props.onToggleMode}
        testID={props.testID}
      />
      <PodSheetRow
        label="システム設定に従う"
        trailing={props.followingSystem ? '使用中' : null}
        current={props.followingSystem}
        onPress={props.followingSystem ? undefined : props.onFollowSystem}
        testID={`${props.testID}-system`}
      />
    </>
  )
}

const styles = StyleSheet.create({
  sheetNotice: { fontSize: 13, textAlign: 'center', paddingVertical: 24 },
  image: { flex: 1, width: '100%' }
})
