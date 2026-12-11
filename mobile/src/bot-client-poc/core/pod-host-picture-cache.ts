import { utf8ByteLength } from '../../mobile-web-shell/bridge/protocol/bridge-caps'
import type { PodPictureTone } from './pod-chat-model'
import { podPngUriBytes } from './pod-png'
import { podHasUpload } from './pod-shapes'

export type PodHostPicture = {
  /** The avatar it was read for: `upload:<version>`. */
  tag: string
  /** `data:image/png;base64,…` */
  uri: string
  color: string | null
  tone: PodPictureTone
  opaque: boolean
}

export const POD_HOST_PICTURES_STORAGE_KEY = 'podchat.hostBotAvatars.v2'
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
    !podPngUriBytes(uri) ||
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
  if (raw === null || raw.length > POD_HOST_PICTURES_MAX_CHARS) {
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

export function serializePodHostPictures(
  pictures: ReadonlyMap<string, PodHostPicture>,
  priority: readonly string[] = []
): string {
  const ids = new Set(priority)
  const recent = [...pictures.keys()]
  for (let i = recent.length - 1; i >= 0; i--) {
    ids.add(recent[i]!)
  }
  const kept: Array<[string, PodHostPicture]> = []
  let bytes = 2
  for (const id of ids) {
    const pic = pictures.get(id)
    if (!pic || pic.uri.length > POD_HOST_PICTURE_MAX_SAVED_CHARS) {
      continue
    }
    const size =
      utf8ByteLength(JSON.stringify(id)) +
      1 +
      utf8ByteLength(JSON.stringify(pic)) +
      (kept.length ? 1 : 0)
    if (bytes + size > POD_HOST_PICTURES_MAX_CHARS) {
      continue
    }
    kept.unshift([id, pic])
    bytes += size
    if (kept.length === POD_HOST_PICTURES_MAX) {
      break
    }
  }
  return JSON.stringify(Object.fromEntries(kept))
}
