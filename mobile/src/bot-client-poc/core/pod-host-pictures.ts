import { canAdmit, trimMemory, selectPodPictureUploads } from './pod-host-picture-budget'
import type { PodBot } from './pod-chat-model'
import { preparePodAvatar } from './pod-avatar-upload'
import { podHasUpload } from './pod-shapes'
import type { PodKeyValueStorage } from './pod-stored'
import {
  parsePodHostPictures,
  serializePodHostPictures,
  type PodHostPicture
} from './pod-host-picture-cache'

export * from './pod-host-picture-cache'

type Bot = Pick<PodBot, 'id' | 'avatar'>
export type PodPictureReader = (
  botId: string,
  signal: AbortSignal
) => Promise<string | null | undefined>
type Options = {
  key: string
  storage: PodKeyValueStorage | null
  read: PodPictureReader
  saveDelayMs?: number
}
type Job = { id: string; tag: string }
const RETRY_MS = 30_000

export type PodHostPictures = {
  current(): ReadonlyMap<string, PodHostPicture>
  subscribe(listener: () => void): () => void
  sync(bots: readonly Bot[], complete: boolean, pinned?: readonly string[], retry?: boolean): void
  close(): void
}

class HostPictures {
  pictures = new Map<string, PodHostPicture>()
  listeners = new Set<() => void>()
  clients = new Set<Options>()
  list: { bots: readonly Bot[]; complete: boolean; pins: readonly string[] } | null = null
  active: Options | null = null
  wanted = new Map<string, string>()
  running = new Set<Job>()
  queue: Job[] = []
  empty = new Map<string, { tag: string; until: number }>()
  sizes = new Map<string, { tag: string; length: number }>()
  pinned = new Set<string>()
  ready = false
  loaded: Promise<void> | null = null
  controller = new AbortController()
  retryTimer: ReturnType<typeof setTimeout> | null = null
  saveTimer: ReturnType<typeof setTimeout> | null = null
  saving = Promise.resolve()
  touched = 0
  unsupported = false

  publish(next: Map<string, PodHostPicture>) {
    this.pictures = next
    this.listeners.forEach((fn) => fn())
  }

  save(options: Options) {
    const storage = options.storage
    if (!storage || this.saveTimer !== null) {
      return
    }
    const priority = [...this.pinned, ...this.wanted.keys()]
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null
      const value = serializePodHostPictures(
        this.pictures,
        this.active ? [...this.pinned, ...this.wanted.keys()] : priority
      )
      this.saving = this.saving.then(() => storage.setItem(options.key, value)).catch(() => {})
    }, options.saveDelayMs ?? 400)
  }

  sync(options: Options, bots: readonly Bot[], complete: boolean, pins: readonly string[]) {
    this.active = options
    this.clients.delete(options)
    this.clients.add(options)
    this.list = { bots, complete, pins }
    this.touched = ++clock
    if (this.controller.signal.aborted) {
      this.controller = new AbortController()
    }
    if (this.ready) {
      this.apply()
      return
    }
    if (this.loaded === null) {
      this.loaded = (async () => {
        try {
          const raw = await options.storage?.getItem(options.key)
          const saved = parsePodHostPictures(raw ?? null)
          if (saved) {
            for (const [id, pic] of saved) {
              this.sizes.set(id, { tag: pic.tag, length: pic.uri.length })
            }
            this.publish(saved)
            trimMemory(hosts.values())
          }
        } catch {
          /* Storage is optional. */
        }
        this.ready = true
        this.apply()
      })()
    }
  }

  apply() {
    const options = this.active
    const list = this.list
    if (!list || !options) {
      return
    }
    const uploads = new Map(
      list.bots.flatMap((bot) =>
        podHasUpload(bot) && bot.avatar ? [[bot.id, bot.avatar] as const] : []
      )
    )
    this.pinned = new Set(list.pins)
    this.wanted = selectPodPictureUploads(uploads, list.pins, this.sizes)
    for (const job of this.running) {
      if (this.wanted.get(job.id) !== job.tag) {
        this.cancelled.add(job)
      }
    }
    for (const [id, miss] of this.empty) {
      if (uploads.get(id) !== miss.tag) {
        this.empty.delete(id)
      }
    }
    if (list.complete) {
      for (const id of this.sizes.keys()) {
        if (!uploads.has(id)) {
          this.sizes.delete(id)
        }
      }
      const kept = new Map([...this.pictures].filter(([id]) => this.wanted.has(id)))
      if (kept.size !== this.pictures.size) {
        this.publish(kept)
        this.save(options)
      }
    }
    this.queue = []
    for (const [id, tag] of this.wanted) {
      if (this.pictures.get(id)?.tag === tag || (this.empty.get(id)?.until ?? 0) > Date.now()) {
        continue
      }
      if (!canAdmit(hosts.values(), this, id, tag)) {
        continue
      }
      if (
        ![...this.running].some(
          (job) => job.id === id && job.tag === tag && !this.cancelled.has(job)
        )
      ) {
        this.queue.push({ id, tag })
      }
    }
    trimMemory(hosts.values())
    this.pump()
    this.scheduleRetry()
  }

  cancelled = new WeakSet<Job>()

  pump() {
    while (this.active && !this.unsupported && this.running.size < 2 && this.queue.length) {
      const job = this.queue.shift()!
      this.running.add(job)
      void this.run(job, this.active, this.controller.signal)
    }
  }

  async run(job: Job, options: Options, signal: AbortSignal) {
    const current = () =>
      !signal.aborted && this.wanted.get(job.id) === job.tag && !this.cancelled.has(job)
    try {
      const uri = await options.read(job.id, signal)
      if (!current()) {
        return
      }
      if (uri === undefined) {
        this.unsupported = true
        return
      }
      if (uri && uri.length > 512) {
        await new Promise<void>((resolve) => setTimeout(resolve, 0))
      }
      if (!current()) {
        return
      }
      const prepared = uri ? preparePodAvatar(uri) : null
      const next = new Map(this.pictures)
      next.delete(job.id)
      if (prepared) {
        next.set(job.id, { tag: job.tag, ...prepared })
        this.sizes.set(job.id, { tag: job.tag, length: prepared.uri.length })
      } else {
        this.empty.set(job.id, { tag: job.tag, until: uri ? Infinity : Date.now() + RETRY_MS })
        this.scheduleRetry()
      }
      this.publish(next)
      trimMemory(hosts.values())
      this.save(options)
    } catch {
      /* A transport failure can retry on the next list. */
    } finally {
      this.running.delete(job)
      this.pump()
    }
  }

  scheduleRetry() {
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer)
    }
    this.retryTimer = null
    let next = Infinity
    for (const miss of this.empty.values()) {
      if (miss.until > Date.now()) {
        next = Math.min(next, miss.until)
      }
    }
    if (this.active && Number.isFinite(next)) {
      this.retryTimer = setTimeout(() => this.apply(), Math.max(1, next - Date.now()))
    }
  }

  close(options: Options) {
    this.clients.delete(options)
    if (this.active !== options) {
      return
    }
    this.active = [...this.clients.keys()].pop() ?? null
    if (this.active) {
      this.apply()
      return
    }
    this.list = null
    this.controller.abort()
    this.running.forEach((job) => this.cancelled.add(job))
    this.queue = []
    this.wanted.clear()
    this.empty.clear()
    this.sizes.clear()
    this.pinned.clear()
    this.unsupported = false
    this.scheduleRetry()
  }
}

let clock = 0
const hosts = new Map<string, HostPictures>()

export function rejectPodPictureUri(uri: string) {
  for (const host of hosts.values()) {
    for (const [id, picture] of host.pictures) {
      if (picture.uri !== uri) {
        continue
      }
      host.empty.set(id, { tag: picture.tag, until: Infinity })
      const next = new Map(host.pictures)
      next.delete(id)
      host.publish(next)
      if (host.active) {
        host.save(host.active)
      }
    }
  }
}

export function resetPodHostPicturesMemory(): void {
  for (const host of hosts.values()) {
    for (const client of host.clients.keys()) {
      host.close(client)
    }
    if (host.saveTimer !== null) {
      clearTimeout(host.saveTimer)
    }
  }
  hosts.clear()
}

export function createPodHostPictures(options: Options): PodHostPictures {
  let store = hosts.get(options.key)
  if (!store) {
    store = new HostPictures()
    hosts.set(options.key, store)
  }
  const host = store
  return {
    current: () => host.pictures,
    subscribe(listener) {
      host.listeners.add(listener)
      return () => host.listeners.delete(listener)
    },
    sync(bots, complete, pins = [], retry = false) {
      if (retry) {
        host.empty.clear()
        host.unsupported = false
      }
      host.sync(options, bots, complete, pins)
    },
    close: () => host.close(options)
  }
}
