import * as z from 'zod'
import { salvagingArray } from '../../../../src/shared/validation/zod-salvage'
import { bindDeferredRpcOperation, defineRpcOperation } from '../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../transport/rpc/rpc-operation-result-reader'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import { podAlertEvent, podAlertReady, type PodAlertSource } from '../core/pod-notify-model'

const frame = z.union([podAlertReady, podAlertEvent])
const missed = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'pod.notifications.missed',
    method: 'notifications.getMissedSince',
    acceptance: 'require-result-or-throw-message',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant(
      'pod-alerts',
      z.object({
        epoch: z.string().min(1),
        notifications: salvagingArray(podAlertEvent)
      })
    )
  })
)

export function rpcPodAlerts(client: RpcClient): PodAlertSource {
  return {
    subscribe(listener) {
      return client.subscribe('notifications.subscribe', {}, (raw) => {
        const parsed = frame.safeParse(raw)
        if (parsed.success) {
          listener(parsed.data)
        }
      })
    },
    async missed({ epoch, seq }, signal) {
      const reply = await missed.request(client, { lastSeenSeq: seq, epoch }, { signal })
      return missed.interpret(reply)
    }
  }
}
