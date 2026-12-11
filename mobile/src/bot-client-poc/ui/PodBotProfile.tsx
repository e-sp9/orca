// A bot's profile, opened from the chat's … menu and drawn over the chat in the chat's own pane (so
// beside the list on an unfolded Fold it stays on the right, and going back shows the chat exactly
// as it was left). Two floating circles stay at the top (back, and a … menu) while the page scrolls
// and fades under them: the bot's avatar and name (a tap changes its look),
// what it is doing, and the few things that can be set for it from the phone. Every row does something or reports something real; nothing here
// stands in for a feature PodChat doesn't have. A bot keeps the picture its desktop set: a tap on
// it picks its theme colour; any other bot's tap picks its shape and colour.
import { useMemo, useRef, type ComponentRef } from 'react'
import {
  type GestureResponderEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View
} from 'react-native'
import {
  podBotStatus,
  podBotStatusLabel,
  podHostStateLabel,
  podThemeChoice,
  type PodThemeChoice
} from '../core/pod-bot-profile'
import type { PodBot, PodGlyph, PodHostLink } from '../core/pod-chat-model'
import { podProfileWorkers } from '../core/pod-workers'
import { PodBotGlyph } from './PodBotGlyph'
import { POD_CHAT_HEADER_ROW } from './PodChatHeader'
import { PodDemoTag } from './PodDemoTag'
import { PodFade, type PodFadeStop } from './PodFade'
import { BackIcon, CopyIcon, DesktopIcon, MoreIcon } from './PodIcons'
import { ChatIcon, ComposeIcon, PinIcon, PulseIcon, ThemeIcon, WorkerIcon } from './PodMenuIcons'
import { AvatarIcon, GroupsIcon } from './PodOrganizeIcons'
import { podLookCaption, type PodAvatarChoice, type PodHostLook } from '../core/pod-shapes'
import { PodToast, type PodToastAction } from './PodToast'
import {
  PodOverlayBackground,
  podPressOrigin,
  usePodOverlayFocus,
  type PodFocusTarget
} from './PodOverlay'
import { PodPopover, type PodPopoverItem } from './PodPopover'
import {
  PodGroup,
  PodGroupHeading,
  PodGroupNote,
  PodGroupRow,
  PodSwitch,
  PodThemeSegments,
  usePodStackedControl
} from './PodSettingsGroup'
import {
  POD_MIN_TAP_TARGET,
  PodThemeContext,
  podChatTheme,
  podFloatShadow,
  usePodTheme,
  type PodTheme,
  type PodThemeMode
} from './pod-theme'
import { POD_LAYER, usePodDismiss } from './use-pod-dismiss'

export type PodBotProfileProps = {
  bot: PodBot
  glyph: PodGlyph
  /** A picture or emoji the desktop set: the bot keeps it, and only its colour is picked. */
  hostLook: PodHostLook
  /** What the person picked for the bot's look, if anything. */
  avatarChoice: PodAvatarChoice | undefined
  pinned: boolean
  /** The group the person put the bot in; null for none. */
  groupName: string | null
  /** How many chats the bot has; null until they are read. */
  chatCount: number | null
  host: PodHostLink
  mode: PodThemeMode
  followingSystem: boolean
  demo: boolean
  topInset: number
  bottomInset: number
  leftInset: number
  rightInset: number
  origin: PodFocusTarget
  menu: { origin: PodFocusTarget } | null
  onOpenMenu: (origin: PodFocusTarget) => void
  onCloseMenu: () => void
  creatingThread: boolean
  toast: string | null
  toastAction?: PodToastAction | null
  onBack: () => void
  onOpenThreads: (event: GestureResponderEvent) => void
  onOpenHost: (event: GestureResponderEvent) => void
  onTogglePin: () => void
  /** Change the bot's look: its shape and colour, or (with a desktop picture) its theme colour. */
  onOpenAvatar: (event: GestureResponderEvent) => void
  onOpenGroup: (event: GestureResponderEvent) => void
  onNewThread: () => void
  onTheme: (choice: PodThemeChoice) => void
  onCopyId: () => void
}

const ROW = POD_CHAT_HEADER_ROW
const HEADER_FADE = 26
const GLYPH = 96

/** The profile takes the bot's theme colour, as its chat does: the switch fills with it. */
export function PodBotProfile(props: PodBotProfileProps) {
  const base = usePodTheme()
  const theme = useMemo(() => podChatTheme(base, props.glyph.color), [base, props.glyph.color])
  return (
    <PodThemeContext.Provider value={theme}>
      <Profile {...props} />
    </PodThemeContext.Provider>
  )
}

function Profile(props: PodBotProfileProps) {
  const theme = usePodTheme()
  const styles = useMemo(() => createStyles(theme), [theme])
  const menuOpen = props.menu !== null
  const back = useRef<ComponentRef<typeof View>>(null)
  usePodOverlayFocus(() => back.current, props.origin)
  const stacked = usePodStackedControl()
  usePodDismiss(props.onBack, POD_LAYER.profile)
  const { bot, host } = props
  const headerTop = props.topInset + 8
  const headerBottom = headerTop + ROW
  const status = podBotStatus(bot)
  const workerRow = podProfileWorkers(bot)
  const lookAction = props.hostLook ? 'テーマカラーを変更' : 'アバターとカラーを変更'
  // Solid behind the status bar and most of the two circles, then clear: the page dims away
  // under them as it scrolls instead of being cut at a line.
  const fade = useMemo<PodFadeStop[]>(
    () => [
      { at: 0, opacity: 1 },
      { at: props.topInset + 4, opacity: 1 },
      { at: headerTop + ROW / 2, opacity: 0.96 },
      { at: headerBottom, opacity: 0.88 },
      { at: headerBottom + HEADER_FADE * 0.4, opacity: 0.5 },
      { at: headerBottom + HEADER_FADE * 0.75, opacity: 0.14 },
      { at: headerBottom + HEADER_FADE, opacity: 0 }
    ],
    [props.topInset, headerTop, headerBottom]
  )
  const menu: PodPopoverItem[] = [
    {
      key: 'copy-id',
      label: 'Bot ID をコピー',
      icon: (color) => <CopyIcon color={color} size={19} />,
      onPress: props.onCopyId
    },
    {
      key: 'pin',
      label: props.pinned ? 'ピン留めを外す' : 'ピン留めする',
      icon: (color) => <PinIcon color={color} />,
      onPress: props.onTogglePin
    }
  ]
  return (
    <View
      style={[StyleSheet.absoluteFill, styles.pane]}
      testID="pod-profile"
      accessibilityViewIsModal
    >
      <PodOverlayBackground covered={menuOpen} style={styles.scroll}>
        <ScrollView
          testID="pod-profile-scroll"
          style={styles.scroll}
          contentContainerStyle={[
            styles.content,
            { paddingTop: headerBottom + 20, paddingBottom: 16 }
          ]}
        >
          <View style={styles.hero}>
            <Pressable
              testID="pod-profile-avatar"
              accessibilityRole="button"
              accessibilityLabel={lookAction}
              onPress={props.onOpenAvatar}
              style={({ pressed }) => pressed && styles.pressed}
            >
              <PodBotGlyph
                glyph={props.glyph}
                size={GLYPH}
                starred={props.pinned}
                ringColor={theme.bg}
              />
            </Pressable>
            <Text
              testID="pod-profile-name"
              accessibilityRole="header"
              numberOfLines={3}
              style={styles.name}
            >
              {bot.name}
            </Text>
            <Pressable
              testID="pod-profile-dress"
              accessibilityRole="button"
              accessibilityLabel={lookAction}
              onPress={props.onOpenAvatar}
              style={({ pressed }) => [styles.dress, pressed && styles.pressed]}
            >
              <Text style={styles.dressText}>
                {props.hostLook ? 'テーマカラー' : 'アバターとカラー'}
              </Text>
            </Pressable>
          </View>

          <PodGroup>
            <PodGroupRow
              first
              testID="pod-profile-threads"
              icon={(color) => <ChatIcon color={color} />}
              label="チャット履歴"
              value={props.chatCount === null ? null : `開いている ${props.chatCount} 件`}
              chevron
              onPress={props.onOpenThreads}
            />
            <PodGroupRow
              testID="pod-profile-host"
              icon={(color) => <DesktopIcon color={color} size={20} />}
              label="接続先ホスト"
              value={`${host.name} · ${podHostStateLabel(host.state)}`}
              chevron
              onPress={props.onOpenHost}
            />
            <PodGroupRow
              testID="pod-profile-status"
              icon={(color) => <PulseIcon color={color} />}
              label="ステータス"
              value={podBotStatusLabel(status)}
              valueAccent={status.kind === 'needs-you'}
            />
            {workerRow ? (
              <PodGroupRow
                testID="pod-profile-workers"
                icon={(color) => <WorkerIcon color={color} />}
                label={workerRow.label}
                value={workerRow.value}
              />
            ) : null}
          </PodGroup>

          <PodGroupHeading>Bot を設定</PodGroupHeading>
          <PodGroup>
            <PodGroupRow
              first
              testID="pod-profile-pin"
              icon={(color) => <PinIcon color={color} />}
              label="ピン留め"
              control={<PodSwitch on={props.pinned} testID="pod-profile-pin-switch" />}
              accessibilityRole="switch"
              accessibilityState={{ checked: props.pinned }}
              accessibilityLabel="ピン留め"
              onPress={props.onTogglePin}
            />
            <PodGroupRow
              testID="pod-profile-group"
              icon={(color) => <GroupsIcon color={color} />}
              label="セクション"
              value={props.groupName ?? 'なし'}
              chevron
              onPress={props.onOpenGroup}
            />
            <PodGroupRow
              testID="pod-profile-avatar-row"
              icon={(color) => <AvatarIcon color={color} />}
              label={props.hostLook ? 'テーマカラー' : 'アバター・カラー'}
              value={podLookCaption(props.glyph, props.hostLook, props.avatarChoice)}
              chevron
              onPress={props.onOpenAvatar}
            />
            <PodGroupRow
              testID="pod-profile-new-thread"
              icon={(color) => <ComposeIcon color={color} />}
              label="新しいチャットを始める"
              chevron
              onPress={props.onNewThread}
              disabled={props.creatingThread}
            />
            <PodGroupRow
              testID="pod-profile-theme-row"
              icon={(color) => <ThemeIcon color={color} />}
              label="外観テーマ"
              stacked={stacked}
              control={
                <PodThemeSegments
                  testID="pod-profile-theme"
                  choice={podThemeChoice(props.mode, props.followingSystem)}
                  onChoice={props.onTheme}
                />
              }
            />
          </PodGroup>
          <PodGroupNote>
            ピン留めした Bot だけが一覧の上部に大きく並び、ほかは下の一覧に並びます。外観テーマは
            PodChat 全体に適用されます。
          </PodGroupNote>
        </ScrollView>

        <PodFade id="pod-fade-profile-top" color={theme.bg} edge="top" stops={fade} />
        <View style={[styles.header, { top: headerTop }]} pointerEvents="box-none">
          <Pressable
            ref={back}
            testID="pod-profile-back"
            accessibilityRole="button"
            accessibilityLabel="チャットに戻る"
            onPress={props.onBack}
            style={[styles.circle, podFloatShadow(theme)]}
          >
            <BackIcon color={theme.ink} />
          </Pressable>
          <View style={styles.headerRight} pointerEvents="box-none">
            {props.demo ? <PodDemoTag floating /> : null}
            <Pressable
              testID="pod-profile-menu"
              accessibilityRole="button"
              accessibilityLabel="メニュー"
              accessibilityState={{ expanded: menuOpen }}
              onPress={(event) => props.onOpenMenu(podPressOrigin(event))}
              style={[styles.circle, podFloatShadow(theme)]}
            >
              <MoreIcon color={theme.ink} />
            </Pressable>
          </View>
        </View>
        <PodToast
          message={props.toast}
          action={props.toastAction ?? null}
          bottom={props.bottomInset}
          docked
        />
      </PodOverlayBackground>
      {props.menu ? (
        <PodPopover
          testID="pod-profile-popover"
          top={headerBottom + 8}
          insets={{
            top: props.topInset,
            left: props.leftInset,
            right: props.rightInset,
            bottom: props.bottomInset
          }}
          origin={props.menu.origin}
          items={menu}
          onClose={props.onCloseMenu}
        />
      ) : null}
    </View>
  )
}

function createStyles(theme: PodTheme) {
  return StyleSheet.create({
    pane: { backgroundColor: theme.bg, zIndex: 20 },
    scroll: { flex: 1 },
    content: { width: '100%', maxWidth: 560, alignSelf: 'center', paddingHorizontal: 14 },
    hero: { alignItems: 'center', paddingTop: 8, paddingBottom: 24, paddingHorizontal: 12 },
    pressed: { opacity: 0.7 },
    dress: {
      minHeight: POD_MIN_TAP_TARGET,
      borderRadius: 18,
      paddingHorizontal: 18,
      paddingVertical: 7,
      marginTop: 12,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.surfaceHover
    },
    dressText: { fontSize: 13.5, fontWeight: '500', color: theme.ink },
    name: {
      color: theme.ink,
      fontSize: 24,
      lineHeight: 31,
      fontWeight: '700',
      letterSpacing: -0.3,
      textAlign: 'center',
      marginTop: 18
    },
    header: {
      position: 'absolute',
      left: 12,
      right: 12,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between'
    },
    headerRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    circle: {
      width: ROW,
      height: ROW,
      borderRadius: ROW / 2,
      alignItems: 'center',
      justifyContent: 'center'
    }
  })
}
