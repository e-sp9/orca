import { chatJa } from '../locales/pod-chat-ja'
import type { PodFocusTarget } from './PodOverlay'
// The chat's … menu: things that all work from here. The bot's profile, a search inside this chat,
// the bot's other chats, closing or deleting this one (not Home), a new chat, pinning the bot and
// putting it in a group, the host's AI usage (so a phone in a chat needn't go back to the list for
// it), and reading the lists again.
import { GaugeIcon, SearchIcon } from './PodIcons'
import { ComposeIcon, PinIcon, ProfileIcon, RefreshIcon, SwitchIcon } from './PodMenuIcons'
import { GroupsIcon } from './PodOrganizeIcons'
import { PodPopover, type PodPopoverItem } from './PodPopover'
import { TabCloseIcon } from './PodThreadIcons'

export function PodChatMenu(props: {
  top: number
  insets: Parameters<typeof PodPopover>[0]['insets']
  origin: PodFocusTarget
  creatingThread: boolean
  /** The person pinned this bot. */
  pinned: boolean
  onTogglePin: () => void
  onOpenGroup: () => void
  onClose: () => void
  onOpenProfile: () => void
  onSearch: () => void
  onOpenThreads: () => void
  /** The open chat's tidy-up sheet; absent on Home, which is never closed or deleted. */
  onThreadActions?: () => void
  onNewThread: () => void
  /** 使用量とリミット; absent where the host tells no usage. */
  onOpenUsage?: () => void
  onRefresh: () => void
}) {
  const items: PodPopoverItem[] = [
    {
      key: 'profile',
      label: chatJa.showProfile,
      icon: (color) => <ProfileIcon color={color} />,
      onPress: props.onOpenProfile
    },
    {
      key: 'search',
      label: chatJa.searchChat,
      icon: (color) => <SearchIcon color={color} size={19} />,
      onPress: props.onSearch
    },
    {
      key: 'threads',
      label: chatJa.switchChat,
      icon: (color) => <SwitchIcon color={color} />,
      onPress: props.onOpenThreads
    },
    ...(props.onThreadActions
      ? [
          {
            key: 'organize',
            label: chatJa.closeOrDelete,
            icon: (color: string) => <TabCloseIcon color={color} />,
            onPress: props.onThreadActions
          }
        ]
      : []),
    {
      key: 'new',
      label: chatJa.newChat,
      icon: (color) => <ComposeIcon color={color} />,
      onPress: props.onNewThread,
      disabled: props.creatingThread
    },
    {
      key: 'pin',
      label: props.pinned ? 'ピン留めを外す' : 'ピン留めする',
      icon: (color) => <PinIcon color={color} />,
      onPress: props.onTogglePin
    },
    {
      key: 'group',
      label: chatJa.setSection,
      icon: (color) => <GroupsIcon color={color} />,
      onPress: props.onOpenGroup
    },
    ...(props.onOpenUsage
      ? [
          {
            key: 'usage',
            label: chatJa.usage,
            icon: (color: string) => <GaugeIcon color={color} size={20} />,
            onPress: props.onOpenUsage
          }
        ]
      : []),
    {
      key: 'refresh',
      label: chatJa.refresh,
      icon: (color) => <RefreshIcon color={color} />,
      onPress: props.onRefresh
    }
  ]
  return (
    <PodPopover
      testID="pod-chat-popover"
      top={props.top}
      insets={props.insets}
      origin={props.origin}
      items={items}
      onClose={props.onClose}
    />
  )
}
