// Pod Pals: PodChat's own twelve small companions and their twelve body colours. Every bot gets
// one of each from its id (spread so neighbours differ), and the person can dress a bot in any
// other from its profile. Kept pure so the hand-out is tested without a renderer.
import type { PodBot, PodGlyph, PodPalMotif } from './pod-chat-model'

export const POD_PAL_MOTIFS: readonly [PodPalMotif, ...PodPalMotif[]] = [
  'cat',
  'bear',
  'bunny',
  'bird',
  'fox',
  'owl',
  'sprout',
  'star',
  'spirit',
  'robo',
  'crown',
  'penguin'
]

export const POD_PAL_LABELS: Readonly<Record<PodPalMotif, string>> = {
  cat: 'ねこ',
  bear: 'くま',
  bunny: 'うさぎ',
  bird: 'ことり',
  fox: 'きつね',
  owl: 'ふくろう',
  sprout: 'ふたば',
  star: 'ほし',
  spirit: 'しずく',
  robo: 'ロボ',
  crown: 'おうかん',
  penguin: 'ペンギン'
}

// Clear, bright colours that stand off both canvases (2:1 or more on white and on the Dark
// charcoal) and are light enough for a Pod Pal's dark eyes to read on them.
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

export const POD_PAL_COLORS: readonly { color: string; label: string }[] = POD_GLYPH_PALETTE.map(
  (color, index) => ({ color, label: COLOR_LABELS[index] ?? color })
)

/** What the person picked for a bot; a part left out keeps the bot's own default. */
export type PodAvatarChoice = { motif?: PodPalMotif; color?: string }
export type PodAvatarChoices = ReadonlyMap<string, PodAvatarChoice>

export function isPodPalMotif(value: unknown): value is PodPalMotif {
  return POD_PAL_MOTIFS.some((motif) => motif === value)
}

export function isPodPalColor(value: unknown): value is string {
  return POD_GLYPH_PALETTE.some((color) => color === value)
}

export function podPalColorLabel(color: string): string | null {
  return POD_PAL_COLORS.find((each) => each.color === color.toUpperCase())?.label ?? null
}

function stableHash(value: string): number {
  // FNV-1a: stable across platforms and runs, so a bot keeps its Pod Pal.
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

/** One bot's Pod Pal on its own (no spread); lists use podGlyphAssignments. */
export function podGlyphFor(bot: Pick<PodBot, 'id' | 'avatarColor'>): PodGlyph {
  const hash = stableHash(bot.id)
  const motif = POD_PAL_MOTIFS[hash % POD_PAL_MOTIFS.length] ?? POD_PAL_MOTIFS[0]
  const color =
    hostColor(bot) ??
    POD_GLYPH_PALETTE[(hash >>> 8) % POD_GLYPH_PALETTE.length] ??
    POD_GLYPH_PALETTE[0]
  return { motif, color }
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
 * Every bot's Pod Pal. The defaults are spread so no motif (or palette colour) repeats until all
 * twelve have been used; bots are taken oldest first (then by id), so adding a bot leaves the ones
 * before it alone. What the person picked for a bot then replaces its default, part by part, and
 * never shifts another bot's.
 */
export function podGlyphAssignments(
  bots: readonly Pick<PodBot, 'id' | 'avatarColor' | 'createdAt'>[],
  choices?: PodAvatarChoices
): Map<string, PodGlyph> {
  const ordered = [...bots].sort(
    (a, b) =>
      (a.createdAt ?? Number.POSITIVE_INFINITY) - (b.createdAt ?? Number.POSITIVE_INFINITY) ||
      a.id.localeCompare(b.id)
  )
  const motifs = new Map<PodPalMotif, number>()
  const colors = new Map<string, number>()
  const glyphs = new Map<string, PodGlyph>()
  for (const bot of ordered) {
    const hash = stableHash(bot.id)
    const motif = spreadPick(POD_PAL_MOTIFS, motifs, hash % POD_PAL_MOTIFS.length)
    const color =
      hostColor(bot) ??
      spreadPick(POD_GLYPH_PALETTE, colors, (hash >>> 8) % POD_GLYPH_PALETTE.length)
    const choice = choices?.get(bot.id)
    glyphs.set(bot.id, { motif: choice?.motif ?? motif, color: choice?.color ?? color })
  }
  return glyphs
}

/** Sets parts of a bot's avatar; null puts the bot back in its default. */
export function podAvatarChoicesWith(
  choices: PodAvatarChoices,
  botId: string,
  patch: PodAvatarChoice | null
): Map<string, PodAvatarChoice> {
  const next = new Map(choices)
  if (patch === null) {
    next.delete(botId)
    return next
  }
  const merged: PodAvatarChoice = { ...next.get(botId) }
  if (isPodPalMotif(patch.motif)) {
    merged.motif = patch.motif
  }
  if (isPodPalColor(patch.color)) {
    merged.color = patch.color
  }
  if (merged.motif === undefined && merged.color === undefined) {
    return next
  }
  next.set(botId, merged)
  return next
}
