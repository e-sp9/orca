// What PodChat keeps on the phone between runs (pins, avatars, groups) goes through one small
// store shape. Storage is injected (AsyncStorage in the app, a fake in tests); whatever it hands
// back is sanitized by the value's own parser, so a bad or foreign value reads as "nothing saved".
export type PodKeyValueStorage = {
  getItem(key: string): Promise<string | null>
  setItem(key: string, value: string): Promise<void>
}

export type PodStore<T> = {
  identity?: object
  /** The saved value, or null when nothing (readable) was saved. Rejects when the read itself
   *  failed: a failed read must not look like an empty store that is safe to overwrite. */
  load(): Promise<T | null>
  save(value: T): Promise<void>
}

const storageIdentities = new WeakMap<PodKeyValueStorage, Map<string, object>>()

export function createPodJsonStore<T>(
  storage: PodKeyValueStorage,
  key: string,
  codec: { parse: (raw: string | null) => T | null; serialize: (value: T) => string },
  options?: { reportWriteFailure: boolean }
): PodStore<T> {
  let keys = storageIdentities.get(storage)
  if (!keys) {
    keys = new Map()
    storageIdentities.set(storage, keys)
  }
  const identity = keys.get(key) ?? {}
  keys.set(key, identity)
  return {
    identity,
    load: async () => codec.parse(await storage.getItem(key)),
    async save(value) {
      try {
        await storage.setItem(key, codec.serialize(value))
      } catch (error) {
        if (options?.reportWriteFailure) {
          throw error
        }
      }
    }
  }
}

/** A store that keeps its value in memory only (previews and tests). */
export function createPodMemoryStore<T>(saved: T | null = null): PodStore<T> {
  let value = saved
  return {
    load: async () => value,
    save: async (next: T) => {
      value = next
    }
  }
}
