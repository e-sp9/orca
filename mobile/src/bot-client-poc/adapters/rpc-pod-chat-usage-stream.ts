// The host's `accounts.subscribe` stream as the usage adapter reads it: the official decoder reads
// each payload, and each snapshot it hands over is read again by PodChat's own wire schema. The
// decoder hands over a usage update as its last snapshot with new readings, the very same rosters
// in it; a whole snapshot (`ready`, `snapshot`, its roster revision moved) it reads anew. That is
// how a whole snapshot is told from a usage update, even one saying the same rosters as the frame
// before.
import type { AccountsSnapshot } from '../../accounts/accounts-snapshot'
import { subscribeAccountsSnapshots } from '../../accounts/accounts-snapshot-stream'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import { PodUsageWireSchema, type PodUsageWire } from './rpc-pod-chat-usage-wire'

/** A frame of the stream: a whole snapshot, or a usage update of the stream's last one. */
export type PodUsageFrameKind = 'whole' | 'usage'

/** The decoder handed over its last snapshot with new readings (a usage update): the same rosters,
 *  as the very same objects. A whole snapshot it reads anew has new ones. */
function sameRosters(last: AccountsSnapshot | null, next: AccountsSnapshot): boolean {
  return (
    last !== null &&
    last.claude === next.claude &&
    last.codex === next.codex &&
    last.rateLimits.claudeTarget === next.rateLimits.claudeTarget &&
    last.rateLimits.codexTarget === next.rateLimits.codexTarget &&
    last.rateLimits.antigravityTarget === next.rateLimits.antigravityTarget &&
    last.rateLimits.antigravityAccounts === next.rateLimits.antigravityAccounts
  )
}

export function subscribePodUsageFrames(
  client: RpcClient,
  handlers: {
    onFrame: (wire: PodUsageWire, kind: PodUsageFrameKind) => void
    /** The decoder took a snapshot PodChat's own schema couldn't read. */
    onUnreadable: () => void
    /** The decoder refused a payload (and starts over: its next snapshot is whole). */
    onRefused: () => void
    onStreamError: () => void
  }
): () => void {
  /** The decoder's last snapshot; null after it started over. */
  let decoded: AccountsSnapshot | null = null
  return subscribeAccountsSnapshots(client, {
    onSnapshot: (snapshot) => {
      const kind = sameRosters(decoded, snapshot) ? 'usage' : 'whole'
      decoded = snapshot
      const parsed = PodUsageWireSchema.safeParse(snapshot)
      if (parsed.success) {
        handlers.onFrame(parsed.data, kind)
      } else {
        handlers.onUnreadable()
      }
    },
    onInvalidSnapshot: () => {
      decoded = null
      handlers.onRefused()
    },
    onStreamError: () => {
      decoded = null
      handlers.onStreamError()
    }
  })
}
