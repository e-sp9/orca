import { POD_HOST_PICTURES_MAX, type PodHostPicture } from './pod-host-picture-cache'

export const POD_HOST_MEMORY_CHARS = 8_000_000

type PictureMemory = {
  wanted: ReadonlyMap<string, string>
  pinned: ReadonlySet<string>
  pictures: ReadonlyMap<string, PodHostPicture>
  sizes: ReadonlyMap<string, { tag: string; length: number }>
  touched: number
  publish(next: Map<string, PodHostPicture>): void
}

function rank(host: PictureMemory, id: string) {
  const order = [...host.wanted.keys()].indexOf(id)
  return {
    group: order !== -1 ? (host.pinned.has(id) ? 2 : 1) : 0,
    recent: host.touched,
    order
  }
}
type Rank = ReturnType<typeof rank>
function compare(a: Rank, b: Rank) {
  return a.group - b.group || a.recent - b.recent || b.order - a.order
}

export function canAdmit(
  hosts: Iterable<PictureMemory>,
  host: PictureMemory,
  id: string,
  tag: string
) {
  const known = host.sizes.get(id)
  if (known?.tag !== tag) {
    return true
  }
  let bytes = known.length
  const candidate = rank(host, id)
  for (const other of hosts) {
    for (const [key, pic] of other.pictures) {
      if ((other !== host || key !== id) && compare(rank(other, key), candidate) >= 0) {
        bytes += pic.uri.length
      }
    }
  }
  return bytes <= POD_HOST_MEMORY_CHARS
}

export function trimMemory(hosts: Iterable<PictureMemory>) {
  const entries = Array.from(hosts).flatMap((host) =>
    [...host.pictures].map(([id, pic]) => ({
      host,
      id,
      size: pic.uri.length,
      rank: rank(host, id)
    }))
  )
  let total = entries.reduce((n, e) => n + e.size, 0)
  if (total <= POD_HOST_MEMORY_CHARS) {
    return
  }
  entries.sort((a, b) => compare(a.rank, b.rank))
  for (const { host, id, size } of entries) {
    if (total <= POD_HOST_MEMORY_CHARS) {
      break
    }
    const next = new Map(host.pictures)
    next.delete(id)
    host.publish(next)
    total -= size
  }
}

export function selectPodPictureUploads(
  uploads: ReadonlyMap<string, string>,
  pins: readonly string[],
  sizes: PictureMemory['sizes']
) {
  const ordered = new Set([...pins, ...uploads.keys()])
  const wanted = new Map<string, string>()
  let allocated = 0
  for (const id of ordered) {
    const tag = uploads.get(id)
    if (!tag || wanted.size >= POD_HOST_PICTURES_MAX) {
      continue
    }
    const known = sizes.get(id)
    const size = known?.tag === tag ? known.length : 0
    if (allocated + size > POD_HOST_MEMORY_CHARS) {
      continue
    }
    wanted.set(id, tag)
    allocated += size
  }
  return wanted
}
