// The avatars the person picked survive restarts, per host: bot id → the Pod Pal and the colour
// chosen for it. Anything unreadable, an unknown motif or a colour outside the palette is dropped
// part by part, so a damaged value never dresses a bot in something PodChat can't draw.
import {
  isPodPalColor,
  isPodPalMotif,
  podAvatarChoicesWith,
  type PodAvatarChoice,
  type PodAvatarChoices
} from './pod-pals'
import { createPodJsonStore, type PodKeyValueStorage, type PodStore } from './pod-stored'

export const POD_AVATARS_STORAGE_KEY = 'podchat.botAvatars.v1'
/** The demo host's avatars, kept apart so a demo never redresses the paired desktop's bots. */
export const POD_AVATARS_DEMO_STORAGE_KEY = 'podchat.demo.botAvatars.v1'
/** Far more bots than a host lists; a larger value is cut, oldest entries first. */
export const POD_AVATARS_MAX = 500

export function podHostAvatarsKey(hostId: string): string {
  return `${POD_AVATARS_STORAGE_KEY}.${encodeURIComponent(hostId)}`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** The saved avatars, or null when nothing (readable) was saved. */
export function parsePodAvatars(raw: string | null): Map<string, PodAvatarChoice> | null {
  if (raw === null) {
    return null
  }
  try {
    const value: unknown = JSON.parse(raw)
    if (!isRecord(value)) {
      return null
    }
    const choices = new Map<string, PodAvatarChoice>()
    for (const [botId, saved] of Object.entries(value)) {
      if (botId.length === 0 || !isRecord(saved)) {
        continue
      }
      const choice: PodAvatarChoice = {}
      if (isPodPalMotif(saved.motif)) {
        choice.motif = saved.motif
      }
      if (isPodPalColor(saved.color)) {
        choice.color = saved.color
      }
      if (choice.motif !== undefined || choice.color !== undefined) {
        choices.set(botId, choice)
      }
    }
    return new Map([...choices].slice(-POD_AVATARS_MAX))
  } catch {
    return null
  }
}

export function serializePodAvatars(choices: PodAvatarChoices): string {
  return JSON.stringify(Object.fromEntries([...choices].slice(-POD_AVATARS_MAX)))
}

/** One change to a bot's avatar: parts to set, or null to put the bot back in its default. */
export type PodAvatarOp = { botId: string; choice: PodAvatarChoice | null }

export function applyPodAvatarOp(choices: PodAvatarChoices, op: PodAvatarOp): PodAvatarChoices {
  return podAvatarChoicesWith(choices, op.botId, op.choice)
}

export function createPodAvatarStore(
  storage: PodKeyValueStorage,
  key: string = POD_AVATARS_STORAGE_KEY
): PodStore<PodAvatarChoices> {
  return createPodJsonStore<PodAvatarChoices>(storage, key, {
    parse: parsePodAvatars,
    serialize: serializePodAvatars
  })
}
