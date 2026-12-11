import { readAgentSessionErrorRefusal } from '../../../../src/shared/agent-session/failures/agent-session-write-failure'
import { isLogicalClientCutoverError } from '../../transport/connection/logical-client-cutover-error'
import { isLogicalClientSuspendedError } from '../../transport/connection/logical-client-suspended-error'
import { isRpcDeliveryUnknown } from '../../transport/rpc/rpc-delivery-ambiguity'
import { RpcIncompatibleReplyError } from '../../transport/rpc/rpc-incompatible-reply-error'
import { RpcRefusedError } from '../../transport/rpc/rpc-refused-error'

export const POD_NEW_CHAT_OFFLINE = '接続先につながると、新しいチャットを始められます'
export const POD_NEW_CHAT_BOT_MISSING = 'この Bot が見つかりません。一覧を確認してください'

export function podThreadStartFailureText(error: unknown): string {
  const code =
    readAgentSessionErrorRefusal(error)?.code ??
    (error instanceof RpcRefusedError ? error.code : undefined)
  const message = error instanceof Error ? error.message : null
  if (
    code === 'agent_session_operation_unknown' ||
    isRpcDeliveryUnknown(error) ||
    isLogicalClientCutoverError(error) ||
    error instanceof RpcIncompatibleReplyError
  ) {
    return 'チャットを作成できたか確認できませんでした。履歴を確認してください'
  }
  if (code === 'bot_not_found' || message === 'bot_not_found') {
    return POD_NEW_CHAT_BOT_MISSING
  }
  if (
    code === 'structured_agent_session_unsupported' ||
    code === 'method_not_found' ||
    code === 'method_not_supported' ||
    message === 'agent_not_offered'
  ) {
    return 'この接続先では、この Bot と新しいチャットを始められません'
  }
  if (
    isLogicalClientSuspendedError(error) ||
    message === 'Not connected: bots.session.start' ||
    message === 'Connection interrupted' ||
    message === 'Connection closed'
  ) {
    return POD_NEW_CHAT_OFFLINE
  }
  return '新しいチャットを作れませんでした'
}
