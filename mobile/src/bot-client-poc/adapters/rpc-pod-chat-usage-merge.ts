import {
  POD_USAGE_PROVIDERS,
  type PodUsageProvider,
  type PodUsageProviderId
} from '../core/pod-usage-model'
import type { PodUsageProjection } from './rpc-pod-chat-usage-projection'

type StreamRevision = { reading: number; selection: number }
type StreamRevisions = Partial<Record<PodUsageProviderId, StreamRevision>>

function newer(next: PodUsageProvider, kept: PodUsageProvider): boolean {
  return next.updatedAt !== null && (kept.updatedAt === null || next.updatedAt > kept.updatedAt)
}

function older(next: PodUsageProvider, kept: PodUsageProvider): boolean {
  return next.updatedAt !== null && kept.updatedAt !== null && next.updatedAt < kept.updatedAt
}

function mergePodUsage(
  kept: PodUsageProjection | null,
  next: PodUsageProjection,
  keep: (
    id: PodUsageProviderId,
    before: PodUsageProvider,
    after: PodUsageProvider,
    sameSlot: boolean
  ) => boolean
): PodUsageProjection {
  if (!kept) {
    return next
  }
  const providers: PodUsageProvider[] = []
  const slots: Record<PodUsageProviderId, string | null> = { ...next.slots }
  POD_USAGE_PROVIDERS.forEach((id, index) => {
    const before = kept.providers[index]
    const after = next.providers[index]
    const sameSlot = kept.slots[id] !== null && kept.slots[id] === next.slots[id]
    const keepBefore = (sameSlot && older(after, before)) || keep(id, before, after, sameSlot)
    providers.push(keepBefore ? before : after)
    if (keepBefore) {
      slots[id] = kept.slots[id]
    }
  })
  return { providers, slots }
}

export function createPodUsageMerge() {
  let kept: PodUsageProjection | null = null
  let lastStream: PodUsageProjection | null = null
  const revisions: StreamRevisions = {}
  let streamed = 0

  const takeStream = (next: PodUsageProjection) => {
    streamed += 1
    const previous = lastStream ?? kept
    lastStream = next
    // A full snapshot (including one rebuilt from a delta) repeats other providers' readings.
    POD_USAGE_PROVIDERS.forEach((id, index) => {
      const switched = previous !== null && previous.slots[id] !== next.slots[id]
      const shown = kept?.providers[index]
      if (
        !switched &&
        shown &&
        kept?.slots[id] === next.slots[id] &&
        older(next.providers[index], shown)
      ) {
        return
      }
      if (
        switched ||
        !previous ||
        JSON.stringify(previous.providers[index]) !== JSON.stringify(next.providers[index])
      ) {
        revisions[id] = {
          reading: streamed,
          selection: switched ? streamed : (revisions[id]?.selection ?? 0)
        }
      }
    })
    kept = mergePodUsage(kept, next, (id) => revisions[id]?.reading !== streamed)
    return kept.providers
  }

  const takeList = (next: PodUsageProjection, startedAt: number) => {
    kept = mergePodUsage(kept, next, (id, before, after, sameSlot) => {
      const revision = revisions[id]
      // A newer timestamp can supersede a stream reading, but cannot undo a selection change.
      return (
        !!revision &&
        (revision.selection > startedAt ||
          (revision.reading > startedAt && !(sameSlot && newer(after, before))))
      )
    })
    return kept.providers
  }

  return { currentStreamRevision: () => streamed, takeStream, takeList }
}
