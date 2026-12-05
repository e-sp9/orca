// A fake RpcClient for adapter tests: canned replies by method, a record of every call, and the
// subscribe listeners so a test can push stream frames.
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'

export type FakeRpcCall = { method: string; params: unknown }
export type FakeRpcReplies = Record<string, (params: unknown) => unknown>

export function fakeRpcClient(replies: FakeRpcReplies) {
  const calls: FakeRpcCall[] = []
  const streams: Array<(raw: unknown) => void> = []
  let next = 0
  const port = {
    sendRequest: async (method: string, params?: unknown) => {
      calls.push({ method, params })
      next += 1
      const reply = replies[method]
      return reply
        ? { id: String(next), ok: true as const, result: reply(params) }
        : {
            id: String(next),
            ok: false as const,
            error: { code: 'method_not_found', message: method }
          }
    },
    subscribe: (method: string, params: unknown, onData: (raw: unknown) => void) => {
      calls.push({ method, params })
      streams.push(onData)
      return () => {}
    },
    getState: () => 'connected' as const,
    getActivePath: () => 'relay' as const,
    onStateChange: () => () => {}
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the adapter uses only these members.
  return { client: port as unknown as RpcClient, calls, streams }
}
