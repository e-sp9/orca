// A bot's quick menu, opened by a long press on the talk list (a right click in the web preview):
// pin or unpin it, move its pin along the stage, put it in a group, start a chat, open its
// profile. Moving a pin keeps the sheet open, so a bot can be walked along the stage in a few taps.
import { profileJa } from '../locales/pod-profile-ja'
import { StyleSheet, Text, View } from 'react-native'
import { podBotStatus, podBotStatusLabel } from '../core/pod-bot-profile'
import type { PodBot, PodGlyph } from '../core/pod-chat-model'
import { podBotWorkerSpoken } from '../core/pod-workers'
import { PodBotGlyph } from './PodBotGlyph'
import { ComposeIcon, SwitchIcon, PinIcon, ProfileIcon } from './PodMenuIcons'
import { GroupsIcon, MoveEarlierIcon, MoveLaterIcon } from './PodOrganizeIcons'
import type { PodFocusTarget } from './PodOverlay'
import { PodSheet, PodSheetRow } from './PodSheet'
import { usePodTheme } from './pod-theme'

export function PodBotActionsSheet(props: {
  bot: PodBot
  glyph: PodGlyph
  /** The bot's place on the pinned stage and how many are on it; null when it isn't pinned. */
  pin: { index: number; count: number } | null
  pinned: boolean
  pinsReady: boolean
  groupName: string | null
  creatingThread: boolean
  bottomInset: number
  topInset: number
  origin: PodFocusTarget
  onClose: () => void
  onTogglePin: () => void
  onMovePin: (delta: -1 | 1) => void
  onOpenGroup: () => void
  onOpenThreads: () => void
  onNewThread: () => void
  onOpenProfile: () => void
}) {
  const theme = usePodTheme()
  const { bot, pin } = props
  const status = podBotStatus(bot)
  const workers = podBotWorkerSpoken(bot)
  const about = [
    podBotStatusLabel(status),
    // The status already says it when workers are all there is to say.
    status.kind === 'workers' ? null : workers,
    pin ? `ピン留め ${pin.index + 1} / ${pin.count}` : null,
    props.groupName ? `セクション: ${props.groupName}` : null
  ].filter((part) => part !== null)
  return (
    <PodSheet
      title={bot.name}
      onClose={props.onClose}
      bottomInset={props.bottomInset}
      topInset={props.topInset}
      origin={props.origin}
      testID="pod-sheet-bot-actions"
    >
      <View style={styles.about}>
        <PodBotGlyph glyph={props.glyph} size={44} ringColor={theme.surface} />
        <Text
          numberOfLines={2}
          style={[
            styles.aboutText,
            { color: status.kind === 'needs-you' ? theme.statusAccent : theme.ink3 }
          ]}
        >
          {about.join(' · ')}
        </Text>
      </View>
      {/* Only Home open: still here while the bot has history to look back on. */}
      {(bot.chatCount ?? 0) > 1 || (bot.chatIds?.past.length ?? 0) > 0 ? (
        <PodSheetRow
          testID="pod-bot-actions-threads"
          icon={(color) => <SwitchIcon color={color} size={18} />}
          label={profileJa.switchChat}
          trailing={bot.chatCount ? `開いている ${bot.chatCount}` : null}
          onPress={props.onOpenThreads}
        />
      ) : null}
      <PodSheetRow
        testID="pod-bot-actions-pin"
        icon={(color) => <PinIcon color={color} size={18} />}
        label={props.pinned ? profileJa.unpin : profileJa.pin}
        disabled={!props.pinsReady}
        onPress={props.onTogglePin}
      />
      {props.pinsReady && pin && pin.count >= 2 ? (
        <>
          <PodSheetRow
            testID="pod-bot-actions-earlier"
            icon={(color) => <MoveEarlierIcon color={color} size={18} />}
            label={profileJa.moveEarlier}
            disabled={pin.index === 0}
            onPress={() => props.onMovePin(-1)}
          />
          <PodSheetRow
            testID="pod-bot-actions-later"
            icon={(color) => <MoveLaterIcon color={color} size={18} />}
            label={profileJa.moveLater}
            disabled={pin.index >= pin.count - 1}
            onPress={() => props.onMovePin(1)}
          />
        </>
      ) : null}
      <PodSheetRow
        testID="pod-bot-actions-group"
        icon={(color) => <GroupsIcon color={color} size={18} />}
        label={profileJa.chooseSection}
        trailing={props.groupName ?? 'なし'}
        onPress={props.onOpenGroup}
      />
      <PodSheetRow
        testID="pod-bot-actions-new-thread"
        icon={(color) => <ComposeIcon color={color} size={18} />}
        label={profileJa.newChat}
        disabled={props.creatingThread}
        onPress={props.onNewThread}
      />
      <PodSheetRow
        testID="pod-bot-actions-profile"
        icon={(color) => <ProfileIcon color={color} size={18} />}
        label={profileJa.showProfile}
        onPress={props.onOpenProfile}
      />
    </PodSheet>
  )
}

const styles = StyleSheet.create({
  about: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 10,
    paddingTop: 2,
    paddingBottom: 10
  },
  aboutText: { flex: 1, minWidth: 0, fontSize: 13, lineHeight: 18 }
})
