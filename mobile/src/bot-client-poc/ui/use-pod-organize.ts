// How the person arranges their bots, in one place for the shell: which are pinned (and in what
// order), how each one looks (the desktop's picture, or the shape and colour picked for it), which
// group each is in and which group the list is narrowed to.
// All three are kept per host (the demo host's under keys of its own) and say what happened in a
// toast where the change isn't in front of the person already.
import { listJa } from '../locales/pod-list-ja'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { POD_PINNED_MAX, podPinnedBots } from '../core/pod-bot-list'
import {
  podGroupName,
  podGroupNameProblem,
  podGroupNameProblemText,
  podNewGroupId,
  type PodBotGroups,
  type PodGroupOp
} from '../core/pod-bot-groups'
import type { PodChatFacade } from '../core/pod-chat-facade'
import type { PodBot, PodHostLink } from '../core/pod-chat-model'
import {
  podGlyphAssignments,
  podGlyphFor,
  podHostLook,
  type PodAvatarChoices,
  type PodAvatarPatch
} from '../core/pod-shapes'
import type { PodPinnedStore } from '../core/pod-pinned-store'
import type { PodTalkDrop } from '../core/pod-talk-dnd'
import type { PodFocusTarget } from './PodOverlay'
import type { PodShowToast } from './PodToast'
import type { PodBotsRead } from './use-pod-bots'
import type { PodOrganizeSheet } from './pod-organize-sheet'
import {
  podAsyncAvatarStore,
  podDemoAvatarStore,
  usePodAvatars,
  type PodAvatarStore
} from './use-pod-avatars'
import { usePodHostPictures } from './use-pod-host-pictures'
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
  /** The host's reads; the demo host (`mock`) keeps its arrangement under keys of its own. */
  facade: Pick<PodChatFacade, 'source' | 'readBotAvatar'>
  host: Pick<PodHostLink, 'hostId'>
  botList: Pick<PodBotsRead, 'bots' | 'loaded' | 'loading' | 'error'> &
    Partial<Pick<PodBotsRead, 'pictureRetry'>>
  options: PodOrganizeOptions
  showToast: PodShowToast
}) {
  const { facade, botList, options, showToast } = input
  const { hostId } = input.host
  const demo = facade.source === 'mock'
  const { bots, loaded, loading, error } = botList
  const botsCurrent = loaded && !loading && error === null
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
  const sectionStore = usePodGroups(options.groupStore ?? stores.groups, options.initialGroups)
  const { groups, groupsReady, changeGroups, groupsSaveStatus, retryGroupsSave, whenGroupsSaved } =
    sectionStore
  const announcedFailure = useRef(false)
  useEffect(() => {
    if (groupsSaveStatus === 'failed' && !announcedFailure.current) {
      showToast(listJa.saveFailed, { label: listJa.retrySave, onPress: retryGroupsSave })
    }
    announcedFailure.current = groupsSaveStatus === 'failed'
  }, [groupsSaveStatus, retryGroupsSave, showToast])
  const sayWhenSaved = (message: string) => {
    void whenGroupsSaved().then((saved) => {
      if (saved) {
        showToast(message)
      }
    })
  }
  const [groupId, setGroupId] = useState<string | null>(options.initialGroupId ?? null)

  const { pinnedIds, ready: pinsReady, toggle, move, place } = pins
  const pinned = useMemo(() => podPinnedBots(bots, pinnedIds), [bots, pinnedIds])
  const scopedPins = groups.groups.some((group) => group.id === groupId)
    ? pinned.filter((bot) => groups.memberOf.get(bot.id) === groupId)
    : pinned
  const knownBots = useMemo(
    () => (botsCurrent ? new Set(bots.map((bot) => bot.id)) : undefined),
    [bots, botsCurrent]
  )
  const pictures = usePodHostPictures({
    facade,
    hostId,
    bots,
    pinnedIds,
    retry: botList.pictureRetry ?? 0,
    complete: botsCurrent
  })
  const glyphs = useMemo(
    () => podGlyphAssignments(bots, avatars.choices, pictures),
    [bots, avatars.choices, pictures]
  )
  const glyphOf = useCallback((bot: PodBot) => glyphs.get(bot.id) ?? podGlyphFor(bot), [glyphs])
  // Each bot's colour with nothing picked for it: what "自動" in its colour sheet gives back.
  const autoGlyphs = useMemo(() => podGlyphAssignments(bots, undefined, pictures), [bots, pictures])
  const autoColorOf = useCallback(
    (bot: PodBot) => (autoGlyphs.get(bot.id) ?? podGlyphFor(bot)).color,
    [autoGlyphs]
  )
  /** A bot's look as its profile shows it: the glyph, what the desktop set, what was picked. */
  const lookOf = (bot: PodBot) => ({
    glyph: glyphOf(bot),
    hostLook: podHostLook(bot),
    avatarChoice: avatars.choices.get(bot.id)
  })

  const togglePin = (botId: string) => {
    if (!pinsReady) {
      return false
    }
    const next = toggle(botId, knownBots, true)
    if (next === null) {
      if (!knownBots || knownBots.has(botId)) {
        showToast(listJa.pinLimit(POD_PINNED_MAX))
      }
      return false
    }
    showToast(next.includes(botId) ? listJa.pinnedToast : listJa.unpinnedToast)
    return true
  }
  const movePin = (botId: string, delta: -1 | 1, shown: readonly PodBot[] = scopedPins) =>
    move(
      botId,
      delta,
      shown.map((bot) => bot.id)
    )
  const groupLabel = (groupId: string | null, state: PodBotGroups = groups) =>
    groupId === null ? null : (state.groups.find((group) => group.id === groupId)?.name ?? null)
  /** What a drop on the talk list asked for: a pin placed, a pin taken off, a group joined. */
  const dropBot = (drop: PodTalkDrop, shown: readonly PodBot[] = scopedPins) => {
    if (drop.kind === 'assign') {
      return assignGroup(drop.botId, drop.groupId)
    }
    const pinned = pinnedIds.includes(drop.botId)
    if (!pinsReady || (drop.kind === 'unpin' && !pinned)) {
      return false
    }
    if (drop.kind === 'place-pin') {
      const ids = shown.map((bot) => bot.id)
      const next = place(drop.botId, drop.index, ids, knownBots)
      if (next === null && !pinned) {
        showToast(listJa.pinLimit(POD_PINNED_MAX))
      } else if (next !== null && !pinned) {
        showToast(listJa.pinnedToast)
      }
      return next !== null
    }
    if (
      (drop.groupId !== undefined && !groupsReady) ||
      toggle(drop.botId, knownBots, true) === null
    ) {
      return false
    }
    if (drop.groupId === undefined) {
      showToast(listJa.unpinnedToast)
      return true
    }
    const updated = changeGroups({ kind: 'assign', botId: drop.botId, groupId: drop.groupId })
    const name = updated ? groupLabel(drop.groupId, updated) : null
    if (updated) {
      sayWhenSaved(
        name
          ? `ピン留めを外して「${name}」に入れました`
          : 'ピン留めを外してセクションから外しました'
      )
    } else {
      showToast(listJa.unpinnedToast)
    }
    return true
  }
  /** Puts a group at `index` in the order (a drag in the groups sheet or along the pills). */
  const placeGroup = (groupId: string, index: number) =>
    changeGroups({ kind: 'place', groupId, index }) !== null
  const setAvatar = (botId: string, choice: PodAvatarPatch | null) => {
    avatars.setAvatar(botId, choice)
    if (choice === null) {
      showToast(listJa.resetAvatar)
    }
  }
  const assignGroup = (botId: string, next: string | null) => {
    const updated = changeGroups({ kind: 'assign', botId, groupId: next })
    if (!updated) {
      return false
    }
    const name = updated.groups.find((group) => group.id === next)?.name
    sayWhenSaved(name ? `「${name}」に入れました` : 'セクションから外しました')
    return true
  }
  /** Makes a group, and puts `botId` in it when one is given: the new group's id, or null. */
  const createGroup = (name: string, botId?: string): string | null => {
    const id = podNewGroupId()
    const updated = changeGroups((current) => {
      const problem = podGroupNameProblem(current, name)
      if (problem) {
        showToast(podGroupNameProblemText(problem))
        return null
      }
      return { kind: 'create', id, name, botId }
    })
    if (!updated) {
      return null
    }
    if (botId !== undefined) {
      sayWhenSaved(`「${podGroupName(name)}」を作って入れました`)
    }
    return id
  }
  const changeGroup = (op: PodGroupOp) => {
    const updated = changeGroups(op)
    if (updated && op.kind === 'remove' && op.groupId === groupId) {
      setGroupId(null)
    }
  }
  return {
    pinnedIds,
    pinned,
    scopedPins,
    pinsReady,
    ...sectionStore,
    glyphOf,
    autoColorOf,
    lookOf,
    choices: avatars.choices,
    groupId,
    setGroupId,
    togglePin,
    movePin,
    dropBot,
    placeGroup,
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
    onDropBot: organize.dropBot,
    onPlaceGroup: organize.placeGroup,
    onGroup: organize.setGroupId,
    onToggleSection: (sectionId: string, collapsed: boolean) =>
      organize.changeGroup({ kind: 'collapse', sectionId, collapsed }),
    onManageGroups: (origin: PodFocusTarget) => open({ kind: 'groups' }, origin),
    onAddToGroup: (groupId: string, origin: PodFocusTarget) =>
      open({ kind: 'group-add', groupId }, origin)
  }
}
