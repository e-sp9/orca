import { PrioritySemaphore } from '../../../../src/shared/concurrency/priority-semaphore'
import type { PodChatFacade } from './pod-chat-facade'

type Entry = { uri: string; expires: number; bytes: number }
type Flight = {
  controller: AbortController
  priority: number
  users: number
  result: Promise<string | null>
}

const defaults = { ttl: 20 * 60_000, bytes: 48 * 1024 * 1024, count: 64 }

// Owned by the host's chat shell. Removing the host also drops the cache, even if its ID is reused.
export function createPodImageCache(hostId: string, limits = defaults) {
  const saved = new Map<string, Entry>()
  const pending = new Map<string, Flight>()
  const slots = new PrioritySemaphore(2)
  let bytes = 0

  function remove(key: string) {
    bytes -= saved.get(key)?.bytes ?? 0
    saved.delete(key)
  }

  function save(key: string, uri: string) {
    const size = 2 * (uri.length + key.length)
    if (size > limits.bytes) {
      return
    }
    const now = Date.now()
    for (const [id, entry] of saved) {
      if (entry.expires <= now) {
        remove(id)
      }
    }
    remove(key)
    saved.set(key, { uri, expires: now + limits.ttl, bytes: size })
    bytes += size
    while (saved.size > limits.count || bytes > limits.bytes) {
      remove(saved.keys().next().value!)
    }
  }

  function start(
    key: string,
    priority: number,
    read: (signal: AbortSignal) => Promise<string | null>
  ) {
    const controller = new AbortController()
    const { signal } = controller
    const flight: Flight = {
      controller,
      priority,
      users: 0,
      result: slots
        .acquire(() => flight.priority, signal)
        .then(async (release) => {
          try {
            const uri = signal.aborted ? null : await read(signal)
            if (uri && !signal.aborted) {
              save(key, uri)
            }
            return uri
          } finally {
            release()
          }
        })
        .catch(() => null)
        .finally(() => {
          if (pending.get(key) === flight) {
            pending.delete(key)
          }
        })
    }
    pending.set(key, flight)
    return flight
  }

  return (
    facade: Pick<PodChatFacade, 'readImage'>,
    workspaceId: string | null,
    chatId: string | null
  ) => {
    const keyOf = (path: string) => JSON.stringify([hostId, workspaceId, chatId, path])
    function cached(path: string) {
      const entry = saved.get(keyOf(path))
      return entry && entry.expires > Date.now() ? entry.uri : null
    }
    async function load(path: string, signal: AbortSignal, refresh = false, priority = 1) {
      if (signal.aborted) {
        return null
      }
      const key = keyOf(path)
      const entry = saved.get(key)
      if (entry) {
        saved.delete(key)
        if (!refresh && entry.expires > Date.now()) {
          saved.set(key, entry)
          return entry.uri
        }
        bytes -= entry.bytes
      }
      const flight =
        pending.get(key) ??
        start(key, priority, (shared) =>
          // Bypass the native attachment cache with no TTL on every miss.
          facade.readImage(path, workspaceId, shared, chatId ?? undefined, true)
        )
      flight.priority = Math.min(priority, flight.priority)
      flight.users++
      const leave = () => {
        if (--flight.users === 0 && pending.get(key) === flight) {
          pending.delete(key)
          flight.controller.abort()
        }
      }
      signal.addEventListener('abort', leave, { once: true })
      try {
        const uri = await flight.result
        return signal.aborted ? null : uri
      } finally {
        signal.removeEventListener('abort', leave)
        if (!signal.aborted) {
          leave()
        }
      }
    }
    function discard(path: string, uri: string) {
      const key = keyOf(path)
      if (saved.get(key)?.uri === uri) {
        remove(key)
      }
    }
    return Object.assign(load, { cached, discard })
  }
}
