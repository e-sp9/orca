// How the person arranges their bots, in one place for the shell: which are pinned (and in what
// order), what each one wears, which group each is in and which group the list is narrowed to.
// All three are kept per host (the demo host's under keys of its own) and say what happened in a
// toast where the change isn't in front of the person already.
import { useCallback, useMemo, useState } from 'react'
import { POD_PINNED_MAX, podPinnedBots } from '../core/pod-bot-list'
import {
  podGroupName,
  podNewGroupId,
  type PodBotGroups,
  type PodGroupOp
} from '../core/pod-bot-groups'
import type { PodBot } from '../core/pod-chat-model'
import {
  podGlyphAssignments,
  podGlyphFor,
  type PodAvatarChoice,
  type PodAvatarChoices
} from '../core/pod-pals'
import type { PodPinnedStore } from '../core/pod-pinned-store'
import type { PodFocusTarget } from './PodOverlay'
import type { PodOrganizeSheet } from './pod-organize-sheet'
import {
  podAsyncAvatarStore,
  podDemoAvatarStore,
  usePodAvatars,
  type PodAvatarStore
} from './use-pod-avatars'
import {
  podAsyncGroupStore,
  podDemoGroupStore,
  usePodGroups,
  type PodGroupStore
} from './use-pod-groups'
import { podAsyncPinnedStore, podDemoPinnedStore, usePodPinned } from './use-pod-pinned'

export type PodOrganizeOptions = {
  /** Pinned bot ids until the saved ones load (or when none were saved). */
  initialPinnedIds?: readonly string[]
  /** Where pins persist; AsyncStorage by default (the demo host's under a key of its own). */
  pinnedStore?: PodPinnedStore
  initialAvatars?: PodAvatarChoices
  avatarStore?: PodAvatarStore
  initialGroups?: PodBotGroups
  groupStore?: PodGroupStore
  /** The group pill picked at the start (previews). */
  initialGroupId?: string
}

export function usePodOrganize(input: {
  demo: boolean
  hostId: string
  bots: readonly PodBot[]
  options: PodOrganizeOptions
  showToast: (message: string) => void
}) {
  const { demo, hostId, bots, options, showToast } = input
  const stores = useMemo(
    () => ({
      pinned: demo ? podDemoPinnedStore : podAsyncPinnedStore(hostId),
      avatars: demo ? podDemoAvatarStore : podAsyncAvatarStore(hostId),
      groups: demo ? podDemoGroupStore : podAsyncGroupStore(hostId)
    }),
    [demo, hostId]
  )
  const pins = usePodPinned(options.pinnedStore ?? stores.pinned, options.initialPinnedIds)
  const avatars = usePodAvatars(options.avatarStore ?? stores.avatars, options.initialAvatars)
  const { groups, changeGroups } = usePodGroups(
    options.groupStore ?? stores.groups,
    options.initialGroups
  )
  const [groupId, setGroupId] = useState<string | null>(options.initialGroupId ?? null)

  const { pinnedIds, toggle, move } = pins
  const pinned = useMemo(() => podPinnedBots(bots, pinnedIds), [bots, pinnedIds])
  const glyphs = useMemo(() => podGlyphAssignments(bots, avatars.choices), [bots, avatars.choices])
  const glyphOf = useCallback((bot: PodBot) => glyphs.get(bot.id) ?? podGlyphFor(bot), [glyphs])

  const togglePin = (botId: string) => {
    if (pinnedIds.includes(botId)) {
      toggle(botId)
      showToast('ピン留めを外しました')
    } else if (pinnedIds.length >= POD_PINNED_MAX) {
      showToast(`ピン留めは ${POD_PINNED_MAX} 件までです`)
    } else {
      toggle(botId)
      showToast('ピン留めしました')
    }
  }
  const movePin = (botId: string, delta: -1 | 1) =>
    move(
      botId,
      delta,
      pinned.map((bot) => bot.id)
    )
  const setAvatar = (botId: string, choice: PodAvatarChoice | null) => {
    avatars.setAvatar(botId, choice)
    if (choice === null) {
      showToast('アバターを初期値に戻しました')
    }
  }
  const assignGroup = (botId: string, next: string | null) => {
    changeGroups({ kind: 'assign', botId, groupId: next })
    const name = groups.groups.find((group) => group.id === next)?.name
    showToast(name ? `「${name}」に入れました` : 'グループから外しました')
  }
  /** Makes a group, and puts `botId` in it when one is given. */
  const createGroup = (name: string, botId?: string) => {
    changeGroups({ kind: 'create', id: podNewGroupId(), name, botId })
    if (botId !== undefined) {
      showToast(`「${podGroupName(name)}」を作って入れました`)
    }
  }
  const changeGroup = (op: PodGroupOp) => {
    changeGroups(op)
    if (op.kind === 'remove' && op.groupId === groupId) {
      setGroupId(null)
    }
  }
  return {
    pinnedIds,
    pinned,
    glyphOf,
    choices: avatars.choices,
    groups,
    groupId,
    setGroupId,
    togglePin,
    movePin,
    setAvatar,
    assignGroup,
    createGroup,
    changeGroup
  }
}

export type PodOrganize = ReturnType<typeof usePodOrganize>

/** What the talk list takes from here: the pins, the groups, and the sheets a bot or a group opens. */
export function podOrganizeListProps(
  organize: PodOrganize,
  open: (sheet: PodOrganizeSheet, origin: PodFocusTarget) => void
) {
  return {
    glyphOf: organize.glyphOf,
    pinned: organize.pinned,
    groups: organize.groups,
    groupId: organize.groupId,
    onTogglePin: organize.togglePin,
    onBotMenu: (botId: string, origin: PodFocusTarget) =>
      open({ kind: 'bot-actions', botId }, origin),
    onGroup: organize.setGroupId,
    onToggleSection: (sectionId: string, collapsed: boolean) =>
      organize.changeGroup({ kind: 'collapse', sectionId, collapsed }),
    onManageGroups: (origin: PodFocusTarget) => open({ kind: 'groups' }, origin),
    onAddToGroup: (groupId: string, origin: PodFocusTarget) =>
      open({ kind: 'group-add', groupId }, origin)
  }
}
