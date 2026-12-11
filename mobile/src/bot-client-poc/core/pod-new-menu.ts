// What the talk list's ＋ offers before anything is made: the bots to start a new chat with (the
// person's pins in their order, then the most recent others) and every bot to pick from, kept
// pure so the order is tested without a renderer.
import { comparePodBots, normalizePodQuery, podPinnedBots } from './pod-bot-list'
import type { PodBot } from './pod-chat-model'

/** Faces in the ＋ sheet's row; nine pins show all nine. */
export const POD_NEW_FACES_MAX = 8

export type PodNewFace = { bot: PodBot; pinned: boolean }

export type PodNewFaces = {
  faces: PodNewFace[]
  /** Some bots are left out of the row: the row ends on a tile to see them all. */
  more: boolean
}

/** The row of faces: pins first in the person's order, then the newest activity first. */
export function podNewChatFaces(
  bots: readonly PodBot[],
  pinnedIds: readonly string[],
  max: number = POD_NEW_FACES_MAX
): PodNewFaces {
  const pinned = podPinnedBots(bots, pinnedIds)
  const pinnedSet = new Set(pinned.map((bot) => bot.id))
  const room = Math.max(0, Math.max(max, pinned.length) - pinned.length)
  const recent = bots
    .filter((bot) => !pinnedSet.has(bot.id))
    .sort(comparePodBots)
    .slice(0, room)
  const faces = [
    ...pinned.map((bot) => ({ bot, pinned: true })),
    ...recent.map((bot) => ({ bot, pinned: false }))
  ]
  return { faces, more: faces.length < bots.length }
}

export type PodNewChatPicks = {
  /** Pinned bots in the person's order. */
  pinned: PodBot[]
  /** The others, newest activity first. */
  recent: PodBot[]
}

/** Every bot to pick from, by name; a pin is listed once, under ピン留め. */
export function podNewChatPicks(
  bots: readonly PodBot[],
  pinnedIds: readonly string[],
  query: string
): PodNewChatPicks {
  const needle = normalizePodQuery(query)
  const matches = (bot: PodBot) =>
    needle.length === 0 || normalizePodQuery(bot.name).includes(needle)
  const pinned = podPinnedBots(bots, pinnedIds)
  const pinnedSet = new Set(pinned.map((bot) => bot.id))
  return {
    pinned: pinned.filter(matches),
    recent: bots.filter((bot) => !pinnedSet.has(bot.id) && matches(bot)).sort(comparePodBots)
  }
}

const FACE_TARGET = 80
const FACE_MIN = 64

/**
 * Each tile's width in a sheet body this wide: a half tile shows at the right edge when the row
 * scrolls, so the row reads as one that goes on. A row that fits starts at the left and stays put.
 */
export function podNewFaceLayout(
  bodyWidth: number,
  count: number,
  more = false
): { width: number; scrolls: boolean; showAll: boolean } {
  const body = Math.max(0, bodyWidth)
  const shown = Math.max(3, Math.floor(body / FACE_TARGET)) + 0.5
  const width = Math.max(FACE_MIN, Math.floor((body / shown) * 10) / 10)
  const showAll = more || count * width > body + 0.5
  return { width, scrolls: (count + Number(showAll)) * width > body + 0.5, showAll }
}
