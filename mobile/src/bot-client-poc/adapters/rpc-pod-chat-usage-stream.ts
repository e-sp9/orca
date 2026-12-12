// The host's `accounts.subscribe` stream as the usage adapter reads it: the official decoder reads
// each payload, and each snapshot it hands over is read again by PodChat's own wire schema. A usage
// update and a whole snapshot are taken alike (rpc-pod-chat-usage-roster): on a link that doesn't
// take usage updates, the host sends each one as a snapshot of its last roster, however old.
import { subscribeAccountsSnapshots } from '../../accounts/accounts-snapshot-stream'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import { PodUsageWireSchema, type PodUsageWire } from './rpc-pod-chat-usage-wire'

export function subscribePodUsageFrames(
  client: RpcClient,
  handlers: {
    onFrame: (wire: PodUsageWire) => void
    /** The decoder took a snapshot PodChat's own schema couldn't read. */
    onUnreadable: () => void
    /** The decoder refused a payload (and starts over: its next snapshot is whole). */
    onRefused: () => void
    onStreamError: () => void
  }
): () => void {
  return subscribeAccountsSnapshots(client, {
    onSnapshot: (snapshot) => {
      const parsed = PodUsageWireSchema.safeParse(snapshot)
      if (parsed.success) {
        handlers.onFrame(parsed.data)
      } else {
        handlers.onUnreadable()
      }
    },
    onInvalidSnapshot: handlers.onRefused,
    onStreamError: handlers.onStreamError
  })
}
