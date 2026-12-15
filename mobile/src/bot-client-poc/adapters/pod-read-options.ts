import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import { waitForRpcClientReconnected } from '../../transport/rpc/rpc-client-reconnect-wait'

export const CONNECT_TIMEOUT_MS = 15_000

export async function podRead<T>(
  client: RpcClient,
  signal: AbortSignal | undefined,
  request: (options: {
    signal?: AbortSignal
    timeoutMs: number
    failWhenDisconnected: true
  }) => Promise<T>
): Promise<T> {
  if (
    client.getState() !== 'connected' &&
    !(await waitForRpcClientReconnected(client, CONNECT_TIMEOUT_MS, signal))
  ) {
    if (signal?.aborted) {
      throw new Error('Read cancelled')
    }
    throw new Error(
      client.getState() === 'auth-failed' ? 'Authentication failed' : 'Timed out while connecting'
    )
  }
  // A disconnect between the wait and frame admission must not start another connect wait.
  return request({ signal, timeoutMs: 30_000, failWhenDisconnected: true })
}
