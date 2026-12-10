// The pinned row survives restarts. Storage is injected (AsyncStorage in the app, a fake in tests),
// and whatever it hands back is sanitized: a bad or foreign value reads as "never pinned".
import { POD_PINNED_MAX } from './pod-bot-list'
import { createPodJsonStore, type PodKeyValueStorage } from './pod-stored'

export type { PodKeyValueStorage }

export const POD_PINNED_STORAGE_KEY = 'podchat.pinnedBotIds.v1'
/** The demo host's pins, kept apart so a demo never changes the paired desktop's pinned row. */
export const POD_PINNED_DEMO_STORAGE_KEY = 'podchat.demo.pinnedBotIds.v1'

export function podHostPinnedKey(hostId: string): string {
  return `${POD_PINNED_STORAGE_KEY}.${encodeURIComponent(hostId)}`
}

/** The saved pins, or null when nothing (readable) was saved, so the caller keeps its default. */
export function parsePodPinned(raw: string | null): string[] | null {
  if (raw === null) {
    return null
  }
  try {
    const value: unknown = JSON.parse(raw)
    if (!Array.isArray(value)) {
      return null
    }
    const ids = value.filter((id): id is string => typeof id === 'string' && id.length > 0)
    return [...new Set(ids)].slice(-POD_PINNED_MAX)
  } catch {
    return null
  }
}

export function createPodPinnedStore(
  storage: PodKeyValueStorage,
  key: string = POD_PINNED_STORAGE_KEY
) {
  const store = createPodJsonStore<readonly string[]>(storage, key, {
    parse: parsePodPinned,
    serialize: (ids) => JSON.stringify([...new Set(ids)].slice(-POD_PINNED_MAX))
  })
  return { ...store, load: () => store.load().catch(() => null) }
}

export type PodPinnedStore = ReturnType<typeof createPodPinnedStore>
