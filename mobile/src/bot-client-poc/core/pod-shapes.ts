// A bot's look when the desktop gave it no picture: one of PodChat's twelve solid shapes (small
// objects with no face) in one of twelve colours. Every bot gets one of each from its id (spread so
// neighbours differ), the person can pick others from its profile, and a desktop picture or colour
// takes over where the host has one. Kept pure so the hand-out is tested without a renderer.
import { parseBotAvatar } from '../../../../src/shared/bot-avatar'
import type { PodBot, PodBotPicture, PodGlyph, PodShapeId } from './pod-chat-model'

export const POD_SHAPES: readonly [PodShapeId, ...PodShapeId[]] = [
  'capsule',
  'monolith',
  'prism',
  'orbit',
  'quatro',
  'hexagon',
  'stack',
  'droplet',
  'cross',
  'dome',
  'spark',
  'pebble'
]

export const POD_SHAPE_LABELS: Readonly<Record<PodShapeId, string>> = {
  capsule: 'カプセル',
  monolith: 'モノリス',
  prism: 'プリズム',
  orbit: 'オービット',
  quatro: 'クアトロ',
  hexagon: 'ヘキサゴン',
  stack: 'スタック',
  droplet: 'ドロップ',
  cross: 'クロス',
  dome: 'ドーム',
  spark: 'スパーク',
  pebble: 'ペブル'
}

// Clear colours that stand off both canvases (2:1 or more on white and on the Dark charcoal).
export const POD_GLYPH_PALETTE: readonly [string, ...string[]] = [
  '#7C5CFC',
  '#FF7A1A',
  '#1E88FF',
  '#22B573',
  '#F04452',
  '#14B8A6',
  '#EC4899',
  '#F2A100',
  '#06AEDD',
  '#7DB61C',
  '#C552E6',
  '#B9743F'
]

const COLOR_LABELS: readonly string[] = [
  'バイオレット',
  'オレンジ',
  'ブルー',
  'グリーン',
  'レッド',
  'ティール',
  'ピンク',
  'イエロー',
  'スカイ',
  'ライム',
  'オーキッド',
  'キャラメル'
]

export const POD_GLYPH_COLORS: readonly { color: string; label: string }[] = POD_GLYPH_PALETTE.map(
  (color, index) => ({ color, label: COLOR_LABELS[index] ?? color })
)

/**
 * What the person picked for a bot; a part left out keeps the bot's own default. A colour on a bot
 * with a desktop picture sets only its theme colour.
 */
export type PodAvatarChoice = { shape?: PodShapeId; color?: string }
export type PodAvatarChoices = ReadonlyMap<string, PodAvatarChoice>

/** A desktop picture's colour, read from its pixels (see pod-avatar-look). */
export type PodPictureColor = PodBotPicture & { color: string | null }

export function isPodShape(value: unknown): value is PodShapeId {
  return POD_SHAPES.some((shape) => shape === value)
}

export function isPodPaletteColor(value: unknown): value is string {
  return POD_GLYPH_PALETTE.some((color) => color === value)
}

export function podColorLabel(color: string): string | null {
  return POD_GLYPH_COLORS.find((each) => each.color === color.toUpperCase())?.label ?? null
}

/** The bot's desktop avatar is an upload: a picture `readBotAvatar` reads. */
export function podHasUpload(bot: Pick<PodBot, 'avatar'>): boolean {
  return parseBotAvatar(bot.avatar ?? null)?.kind === 'upload'
}

/** An emoji the desktop set as the avatar (older Orca's pictures); a mascot or upload is none. */
export function podHostEmoji(bot: Pick<PodBot, 'avatar'>): string | null {
  const parsed = parseBotAvatar(bot.avatar ?? null)
  const emoji = parsed?.kind === 'emoji' ? parsed.emoji.trim() : ''
  // One emoji, joined sequences included; anything longer is not a picture to draw.
  return emoji.length > 0 && emoji.length <= 16 && !/\s/.test(emoji) ? emoji : null
}

/** What the desktop set for a bot that its look keeps: a picture, an emoji, or neither. */
export type PodHostLook = 'picture' | 'emoji' | null

export function podHostLook(bot: Pick<PodBot, 'avatar'>): PodHostLook {
  return podHasUpload(bot) ? 'picture' : podHostEmoji(bot) ? 'emoji' : null
}

/** How the bot's look and colour read in a caption or a row's value. */
export function podLookCaption(
  glyph: PodGlyph,
  hostLook: PodHostLook,
  choice: PodAvatarChoice | undefined
): string {
  if (hostLook) {
    const color = choice?.color ? podColorLabel(choice.color) : null
    const label =
      hostLook === 'emoji'
        ? 'PC の絵文字'
        : glyph.picture
          ? 'PC のアバター'
          : POD_SHAPE_LABELS[glyph.shape]
    return `${label} · ${color ?? '自動'}`
  }
  return [POD_SHAPE_LABELS[glyph.shape], podColorLabel(glyph.color)]
    .filter((part) => part !== null)
    .join(' · ')
}

function stableHash(value: string): number {
  // FNV-1a: stable across platforms and runs, so a bot keeps its shape.
  let hash = 0x811c9dc5
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return hash >>> 0
}

const HEX_COLOR = /^#[0-9a-f]{6}$/i

function hostColor(bot: Pick<PodBot, 'avatarColor'>): string | null {
  return bot.avatarColor && HEX_COLOR.test(bot.avatarColor) ? bot.avatarColor : null
}

function withPicture(
  glyph: PodGlyph,
  bot: Pick<PodBot, 'avatar'>,
  picture: PodPictureColor | undefined
): PodGlyph {
  if (picture && podHasUpload(bot)) {
    return {
      ...glyph,
      picture: { uri: picture.uri, tone: picture.tone, opaque: picture.opaque }
    }
  }
  const emoji = podHostEmoji(bot)
  return emoji ? { ...glyph, emoji } : glyph
}

/** One bot's glyph on its own (no spread); lists use podGlyphAssignments. */
export function podGlyphFor(bot: Pick<PodBot, 'id' | 'avatarColor' | 'avatar'>): PodGlyph {
  const hash = stableHash(bot.id)
  const shape = POD_SHAPES[hash % POD_SHAPES.length] ?? POD_SHAPES[0]
  const color =
    hostColor(bot) ??
    POD_GLYPH_PALETTE[(hash >>> 8) % POD_GLYPH_PALETTE.length] ??
    POD_GLYPH_PALETTE[0]
  return withPicture({ shape, color }, bot, undefined)
}

/** Least used first, then nearest to the bot's own hash pick: a stable spread with no early repeats. */
function spreadPick<T>(choices: readonly [T, ...T[]], used: Map<T, number>, preferred: number): T {
  let best: T = choices[0]
  let bestScore = Number.POSITIVE_INFINITY
  choices.forEach((choice, index) => {
    const distance = (index - preferred + choices.length) % choices.length
    const score = (used.get(choice) ?? 0) * choices.length + distance
    if (score < bestScore) {
      best = choice
      bestScore = score
    }
  })
  used.set(best, (used.get(best) ?? 0) + 1)
  return best
}

/**
 * Every bot's glyph. The default shapes and colours are spread so none repeats until all twelve
 * have been used; bots are taken oldest first (then by id), so adding a bot leaves the ones before
 * it alone. A desktop picture, once read, is drawn instead of the shape and lends its colour where
 * the host set none; it never moves another bot's default, so a picture arriving late shifts
 * nothing. What the person picked then wins, part by part.
 */
export function podGlyphAssignments(
  bots: readonly Pick<PodBot, 'id' | 'avatarColor' | 'createdAt' | 'avatar'>[],
  choices?: PodAvatarChoices,
  pictures?: ReadonlyMap<string, PodPictureColor>
): Map<string, PodGlyph> {
  const ordered = [...bots].sort(
    (a, b) =>
      (a.createdAt ?? Number.POSITIVE_INFINITY) - (b.createdAt ?? Number.POSITIVE_INFINITY) ||
      a.id.localeCompare(b.id)
  )
  const shapes = new Map<PodShapeId, number>()
  const colors = new Map<string, number>()
  const glyphs = new Map<string, PodGlyph>()
  for (const bot of ordered) {
    const hash = stableHash(bot.id)
    const shape = spreadPick(POD_SHAPES, shapes, hash % POD_SHAPES.length)
    const spread =
      hostColor(bot) ??
      spreadPick(POD_GLYPH_PALETTE, colors, (hash >>> 8) % POD_GLYPH_PALETTE.length)
    const picture = pictures?.get(bot.id)
    const color = hostColor(bot) ?? (podHasUpload(bot) ? picture?.color : null) ?? spread
    const choice = choices?.get(bot.id)
    const glyph = withPicture(
      { shape: choice?.shape ?? shape, color: choice?.color ?? color },
      bot,
      picture
    )
    glyphs.set(
      bot.id,
      glyph.picture && choice?.color ? { ...glyph, pictureBorder: choice.color } : glyph
    )
  }
  return glyphs
}

/** A change to a bot's avatar: parts to set, and `color: null` to let the colour follow the
 *  desktop picture (or the bot's default) again. */
export type PodAvatarPatch = { shape?: PodShapeId; color?: string | null }

/** Sets parts of a bot's avatar; null puts the bot back in its default. */
export function podAvatarChoicesWith(
  choices: PodAvatarChoices,
  botId: string,
  patch: PodAvatarPatch | null
): Map<string, PodAvatarChoice> {
  const next = new Map(choices)
  if (patch === null) {
    next.delete(botId)
    return next
  }
  const merged: PodAvatarChoice = { ...next.get(botId) }
  if (isPodShape(patch.shape)) {
    merged.shape = patch.shape
  }
  if (patch.color === null) {
    delete merged.color
  } else if (isPodPaletteColor(patch.color)) {
    merged.color = patch.color
  }
  if (merged.shape === undefined && merged.color === undefined) {
    next.delete(botId)
    return next
  }
  next.set(botId, merged)
  return next
}
