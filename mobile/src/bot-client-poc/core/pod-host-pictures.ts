// The pictures the desktop set for a host's bots (their uploads), kept in memory and on the phone
// per host: each with the upload version it was read for (`upload:<version>`) and its look. A
// picture shows at once on the next start, and is read again only when the desktop's version
// moves; meanwhile the older picture stays. Reads go a few at a time, so a long list never pulls
// every picture over the link at once, and nothing waits on them: a bot shows its shape until its
// picture is in. Saving is best effort: a picture that can't be saved is read again next start.
import type { PodBot, PodPictureTone } from './pod-chat-model'
import { podPictureLook, type PodPictureLook } from './pod-avatar-look'
import { podHasUpload } from './pod-shapes'
import type { PodKeyValueStorage } from './pod-stored'

export type PodHostPicture = {
  /** The avatar it was read for: `upload:<version>`. */
  tag: string
  /** `data:image/png;base64,…` */
  uri: string
  color: string | null
  tone: PodPictureTone
  opaque: boolean
}

export const POD_HOST_PICTURES_STORAGE_KEY = 'podchat.hostBotAvatars.v1'
/** Far more bots than a host lists; past this the least recently read go first. */
export const POD_HOST_PICTURES_MAX = 48
/** What the saved value may come to: Android's AsyncStorage reads a value through a 2 MB window. */
export const POD_HOST_PICTURES_MAX_CHARS = 1_500_000
/** A picture longer than this is kept in memory only. */
export const POD_HOST_PICTURE_MAX_SAVED_CHARS = 400_000
const PNG_DATA_URI = 'data:image/png;base64,'
const TONES: readonly PodPictureTone[] = ['light', 'dark', 'mid']
const HEX_COLOR = /^#[0-9A-F]{6}$/

export function podHostPicturesKey(hostId: string): string {
  return `${POD_HOST_PICTURES_STORAGE_KEY}.${encodeURIComponent(hostId)}`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readPicture(saved: unknown): PodHostPicture | null {
  if (!isRecord(saved)) {
    return null
  }
  const { tag, uri, color, tone, opaque } = saved
  const pictureTone = TONES.find((each) => each === tone)
  if (
    typeof tag !== 'string' ||
    !podHasUpload({ avatar: tag }) ||
    typeof uri !== 'string' ||
    !uri.startsWith(PNG_DATA_URI) ||
    !(color === null || (typeof color === 'string' && HEX_COLOR.test(color))) ||
    pictureTone === undefined ||
    typeof opaque !== 'boolean'
  ) {
    return null
  }
  return { tag, uri, color, tone: pictureTone, opaque }
}

/** The saved pictures (oldest read first), or null when nothing readable was saved. */
export function parsePodHostPictures(raw: string | null): Map<string, PodHostPicture> | null {
  if (raw === null) {
    return null
  }
  try {
    const value: unknown = JSON.parse(raw)
    if (!isRecord(value)) {
      return null
    }
    const pictures = new Map<string, PodHostPicture>()
    for (const [botId, saved] of Object.entries(value)) {
      const picture = botId.length > 0 ? readPicture(saved) : null
      if (picture) {
        pictures.set(botId, picture)
      }
    }
    return new Map([...pictures].slice(-POD_HOST_PICTURES_MAX))
  } catch {
    return null
  }
}

/** The most recently read pictures that fit the saved budget; one too large is left out. */
export function serializePodHostPictures(pictures: ReadonlyMap<string, PodHostPicture>): string {
  const entries = [...pictures].slice(-POD_HOST_PICTURES_MAX)
  const kept: Array<[string, PodHostPicture]> = []
  let size = 2
  // Newest first, so a full budget drops the oldest; then back in reading order.
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const entry = entries[index]
    if (!entry || entry[1].uri.length > POD_HOST_PICTURE_MAX_SAVED_CHARS) {
      continue
    }
    const length = JSON.stringify(entry[1]).length + entry[0].length + 8
    if (size + length > POD_HOST_PICTURES_MAX_CHARS) {
      break
    }
    size += length
    kept.unshift(entry)
  }
  return JSON.stringify(Object.fromEntries(kept))
}

/** Reads a bot's picture from its host: a data URI, or null when the host has none for it. */
export type PodPictureReader = (botId: string, signal: AbortSignal) => Promise<string | null>

export type PodHostPictures = {
  /** The pictures known now, by bot id (an older version's until the new one is read). */
  current(): ReadonlyMap<string, PodHostPicture>
  subscribe(listener: () => void): () => void
  /** The host's bots: reads each upload not known for its version, and when the list is
   *  `complete`, forgets the pictures of bots it no longer lists with one. */
  sync(bots: readonly Pick<PodBot, 'id' | 'avatar'>[], complete: boolean): void
  /** Stops reading (the screen went away); what was read stays for the next one. */
  close(): void
}

type Shared = {
  pictures: ReadonlyMap<string, PodHostPicture>
  /** Upload versions the host answered no picture for, this run. */
  none: Map<string, string>
  listeners: Set<() => void>
  loaded: Promise<void> | null
}

// Per storage key, across screens: a screen mounted again draws what the last one read.
const shared = new Map<string, Shared>()

function sharedFor(key: string): Shared {
  const existing = shared.get(key)
  if (existing) {
    return existing
  }
  const created: Shared = {
    pictures: new Map(),
    none: new Map(),
    listeners: new Set(),
    loaded: null
  }
  shared.set(key, created)
  return created
}

/** Forgets every host's pictures in memory (tests). */
export function resetPodHostPicturesMemory(): void {
  shared.clear()
}

export function createPodHostPictures(options: {
  key: string
  /** Where pictures persist; null keeps them in memory only (the demo host). */
  storage: PodKeyValueStorage | null
  read: PodPictureReader
  look?: (uri: string) => PodPictureLook
  /** How many reads may be out at once. */
  concurrency?: number
  saveDelayMs?: number
}): PodHostPictures {
  const state = sharedFor(options.key)
  const look = options.look ?? podPictureLook
  const concurrency = Math.max(1, options.concurrency ?? 2)
  const saveDelayMs = options.saveDelayMs ?? 400
  const queue: Array<{ botId: string; tag: string }> = []
  const reading = new Map<string, string>()
  let controller = new AbortController()
  let latest: { bots: readonly Pick<PodBot, 'id' | 'avatar'>[]; complete: boolean } | null = null
  let ready = false
  let saveTimer: ReturnType<typeof setTimeout> | null = null

  const publish = (pictures: ReadonlyMap<string, PodHostPicture>) => {
    state.pictures = pictures
    state.listeners.forEach((listener) => listener())
  }
  const save = () => {
    const storage = options.storage
    if (!storage || saveTimer !== null) {
      return
    }
    saveTimer = setTimeout(() => {
      saveTimer = null
      try {
        void storage.setItem(options.key, serializePodHostPictures(state.pictures)).catch(() => {})
      } catch {
        // Saving is best effort: the pictures are read again next start.
      }
    }, saveDelayMs)
  }
  const run = async (botId: string, tag: string, signal: AbortSignal) => {
    reading.set(botId, tag)
    try {
      const uri = await options.read(botId, signal)
      if (signal.aborted) {
        return
      }
      const next = new Map(state.pictures)
      next.delete(botId)
      if (uri?.startsWith(PNG_DATA_URI)) {
        next.set(botId, { tag, uri, ...look(uri) })
        state.none.delete(botId)
      } else {
        state.none.set(botId, tag)
      }
      publish(new Map([...next].slice(-POD_HOST_PICTURES_MAX)))
      save()
    } catch {
      // A failed read goes again with the host's next list.
    } finally {
      if (reading.get(botId) === tag) {
        reading.delete(botId)
      }
    }
  }
  const pump = () => {
    while (reading.size < concurrency && queue.length > 0 && !controller.signal.aborted) {
      const job = queue.shift()
      if (job && reading.get(job.botId) !== job.tag) {
        void run(job.botId, job.tag, controller.signal).then(pump)
      }
    }
  }
  const apply = () => {
    if (!latest || !ready) {
      return
    }
    const { bots, complete } = latest
    if (complete) {
      const listed = new Set(bots.filter((bot) => podHasUpload(bot)).map((bot) => bot.id))
      const kept = new Map([...state.pictures].filter(([botId]) => listed.has(botId)))
      if (kept.size !== state.pictures.size) {
        publish(kept)
        save()
      }
    }
    queue.length = 0
    for (const bot of bots) {
      const tag = bot.avatar ?? null
      if (
        tag !== null &&
        podHasUpload(bot) &&
        state.pictures.get(bot.id)?.tag !== tag &&
        state.none.get(bot.id) !== tag &&
        reading.get(bot.id) !== tag
      ) {
        queue.push({ botId: bot.id, tag })
      }
    }
    pump()
  }
  const load = (): Promise<void> => {
    const storage = options.storage
    state.loaded ??= (async () => {
      if (!storage) {
        return
      }
      try {
        const saved = parsePodHostPictures(await storage.getItem(options.key))
        if (saved && saved.size > 0) {
          // What this run already read is newer than what was saved.
          publish(new Map([...saved, ...state.pictures]))
        }
      } catch {
        // Unreadable storage: every picture is read from the host instead.
      }
    })()
    return state.loaded
  }

  return {
    current: () => state.pictures,
    subscribe(listener) {
      state.listeners.add(listener)
      return () => state.listeners.delete(listener)
    },
    sync(bots, complete) {
      latest = { bots, complete }
      if (controller.signal.aborted) {
        controller = new AbortController()
      }
      if (ready) {
        apply()
        return
      }
      void load().then(() => {
        ready = true
        apply()
      })
    },
    close() {
      controller.abort()
      queue.length = 0
      reading.clear()
    }
  }
}
