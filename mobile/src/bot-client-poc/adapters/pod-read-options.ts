// Allow one 12s relay opening attempt, sharing the rest with the reply.
export const POD_READ_TIMEOUT_MS = 15_000

export function podReadOptions(signal?: AbortSignal) {
  return { signal, timeoutMs: POD_READ_TIMEOUT_MS, budgetSpansConnect: true }
}
