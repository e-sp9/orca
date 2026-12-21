import { isMobileMethodUnavailableError } from '../../transport/rpc/mobile-method-unavailable'
import { podRead } from './pod-read-options'
import { podNotifyBackoff } from '../core/pod-notify-backoff'
import * as z from 'zod'
import { salvagingArray } from '../../../../src/shared/validation/zod-salvage'
import { bindDeferredRpcOperation, defineRpcOperation } from '../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../transport/rpc/rpc-operation-result-reader'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import type { ConnectionState } from '../../transport/connection/connection-state'
import { podAlertEvent, podAlertReady, type PodAlertSource } from '../core/pod-notify-model'
import { notifyJa } from '../locales/pod-notify-ja'

const reason = z.object({ code: z.string().optional(), message: z.string().optional() })
const failure = reason.extend({ error: z.union([reason, z.string()]).optional() })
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
    subscribe(listener, status) {
      let closed = false
      let receivedReady = false
      let authFailed = false
      type Wire = { stop?: () => void; timer?: ReturnType<typeof setTimeout> }
      let wire: Wire | undefined
      const retry = podNotifyBackoff()
      function fail(current: Wire, raw: unknown) {
        if (current !== wire) {
          return
        }
        wire = undefined
        clearTimeout(current.timer)
        const details = failure.safeParse(raw).data
        const nested = details?.error
        const code = (typeof nested === 'string' ? undefined : nested?.code) ?? details?.code
        const message =
          (typeof nested === 'string' ? nested : nested?.message) ??
          details?.message ??
          (typeof raw === 'string' ? raw : undefined)
        const error = (message || code || '通知の購読が終了しました').slice(0, 120)
        const unsupported =
          isMobileMethodUnavailableError(code, message) ||
          code === 'unsupported_method' ||
          code === 'unsupported' ||
          code === 'not_supported' ||
          /method_not_found|unknown method|method not found|unsupported method/i.test(error)
        if (unsupported || code === 'unauthorized' || code === 'permission_denied') {
          closed = true
          status?.({ state: unsupported ? 'unsupported' : 'error', error })
        } else {
          retry.schedule(open)
          status?.({ state: 'retrying', error })
        }
        current.stop?.()
      }

      function waitForReady(current: Wire) {
        clearTimeout(current.timer)
        current.timer = setTimeout(
          () => fail(current, { message: '通知の購読がタイムアウトしました' }),
          30_000
        )
      }

      function open() {
        if (closed || authFailed || wire || retry.pending()) {
          return
        }
        const current: Wire = {}
        wire = current
        if (client.getState() === 'connected') {
          waitForReady(current)
        }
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
              fail(current, raw)
              return
            }
            if (data.type === 'ready') {
              receivedReady = true
              clearTimeout(current.timer)
              status?.({ state: 'subscribed' })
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
        } catch (error) {
          fail(current, error)
        }
      }
      function updateConnection(state: ConnectionState) {
        if (closed) {
          return
        }
        const wasAuthFailed = authFailed
        authFailed = state === 'auth-failed'
        if (authFailed) {
          clearTimeout(wire?.timer)
          retry.cancel()
          status?.({ state: 'error', error: notifyJa.authFailed })
          return
        }
        // The transport replays this registration after authentication.
        if (state === 'connected') {
          if (wasAuthFailed) {
            status?.({ state: receivedReady ? 'retrying' : 'connecting' })
          }
          if (wire) {
            waitForReady(wire)
          } else if (wasAuthFailed) {
            open()
          }
        } else if (wire || wasAuthFailed) {
          clearTimeout(wire?.timer)
          status?.({
            state:
              !receivedReady && (state === 'connecting' || state === 'handshaking')
                ? 'connecting'
                : 'retrying'
          })
          if (wasAuthFailed) {
            open()
          }
        }
      }
      if (client.getState() === 'auth-failed') {
        updateConnection('auth-failed')
      } else {
        status?.({ state: 'connecting' })
        open()
      }
      const unwatch = client.onStateChange(updateConnection)
      return () => {
        closed = true
        unwatch()
        retry.cancel()
        const active = wire
        wire = undefined
        clearTimeout(active?.timer)
        active?.stop?.()
      }
    },
    async missed({ epoch, seq }, signal) {
      const reply = await podRead(client, signal, (options) =>
        missed.request(client, { lastSeenSeq: seq, epoch }, options)
      )
      return missed.interpret(reply)
    }
  }
}
