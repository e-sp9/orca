// A fake RpcClient for adapter tests: canned replies by method (a reply that throws rejects the
// request), a record of every call, the subscribe listeners so a test can push stream frames, and
// the connection epoch a switch moves.
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'

export type FakeRpcCall = { method: string; params: unknown }
export type FakeRpcReplies = Record<string, (params: unknown) => unknown>

export function fakeRpcClient(replies: FakeRpcReplies) {
  const calls: FakeRpcCall[] = []
  const streams: Array<(raw: unknown) => void> = []
  let next = 0
  let generation = 1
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
    getGeneration: () => generation,
    getLastConnectedAt: () => 1,
    onStateChange: () => () => {}
  }
  return {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the adapter uses only these members.
    client: port as unknown as RpcClient,
    calls,
    streams,
    /** The transport moved to a new connection (Direct ⇄ Relay, a replacement session). */
    switchConnection: () => {
      generation += 1
    }
  }
}
