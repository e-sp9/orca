import type { PodFocusTarget } from './PodOverlay'
// The chat's … menu: five things that all work from here. The bot's profile, a search inside this
// chat, the bot's other chats, a new chat, and reading the lists again.
import { SearchIcon } from './PodIcons'
import { ComposeIcon, ProfileIcon, RefreshIcon, SwitchIcon } from './PodMenuIcons'
import { PodPopover, type PodPopoverItem } from './PodPopover'

export function PodChatMenu(props: {
  top: number
  insets: Parameters<typeof PodPopover>[0]['insets']
  origin: PodFocusTarget
  creatingThread: boolean
  onClose: () => void
  onOpenProfile: () => void
  onSearch: () => void
  onOpenThreads: () => void
  onNewThread: () => void
  onRefresh: () => void
}) {
  const items: PodPopoverItem[] = [
    {
      key: 'profile',
      label: 'プロフィールを表示',
      icon: (color) => <ProfileIcon color={color} />,
      onPress: props.onOpenProfile
    },
    {
      key: 'search',
      label: 'チャット内を検索',
      icon: (color) => <SearchIcon color={color} size={19} />,
      onPress: props.onSearch
    },
    {
      key: 'threads',
      label: 'チャットを切り替え',
      icon: (color) => <SwitchIcon color={color} />,
      onPress: props.onOpenThreads
    },
    {
      key: 'new',
      label: '新しいチャット',
      icon: (color) => <ComposeIcon color={color} />,
      onPress: props.onNewThread,
      disabled: props.creatingThread
    },
    {
      key: 'refresh',
      label: '一覧を更新',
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
