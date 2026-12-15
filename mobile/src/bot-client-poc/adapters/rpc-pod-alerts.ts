import { podReadOptions } from './pod-read-options'
import { podNotifyBackoff } from '../core/pod-notify-backoff'
import * as z from 'zod'
import { salvagingArray } from '../../../../src/shared/validation/zod-salvage'
import { bindDeferredRpcOperation, defineRpcOperation } from '../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../transport/rpc/rpc-operation-result-reader'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import { podAlertEvent, podAlertReady, type PodAlertSource } from '../core/pod-notify-model'

const frame = z.union([
  podAlertReady,
  podAlertEvent,
  z.object({ type: z.literal('end') }),
  z.object({ type: z.literal('error') })
])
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
      let closed = false
      type Wire = { stop?: () => void; ready: boolean }
      let wire: Wire | undefined
      const retry = podNotifyBackoff()

      function open() {
        if (closed || wire || retry.pending()) {
          return
        }
        const current: Wire = { ready: false }
        wire = current
        try {
          const stop = client.subscribe('notifications.subscribe', {}, (raw) => {
            if (wire !== current) {
              return
            }
            const parsed = frame.safeParse(raw)
            if (!parsed.success) {
              return
            }
            const data = parsed.data
            if (data.type === 'end' || data.type === 'error') {
              wire = undefined
              if (current.ready) {
                // Even a host that immediately ends every accepted stream must not spin.
                retry.schedule(open)
              }
              current.stop?.()
              return
            }
            if (data.type === 'ready') {
              current.ready = true
            } else {
              retry.reset()
            }
            listener(data)
          })
          if (wire === current) {
            wire.stop = stop
          } else {
            stop()
          }
        } catch {
          wire = undefined
        }
      }
      open()
      const unwatch = client.onStateChange((state) => {
        if (state === 'connected') {
          open()
        }
      })
      return () => {
        closed = true
        unwatch()
        retry.cancel()
        const active = wire
        wire = undefined
        active?.stop?.()
      }
    },
    async missed({ epoch, seq }, signal) {
      const reply = await missed.request(
        client,
        { lastSeenSeq: seq, epoch },
        podReadOptions(signal)
      )
      return missed.interpret(reply)
    }
  }
}
