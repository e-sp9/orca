import { peekHosts } from '../../host-catalog/host-store'
import type { HostProfile } from '../../host-catalog/host-profile'
import { connect } from '../../transport/rpc/direct-rpc-connect'
import { prepareMobileDeviceKeyAuthSession } from '../../transport/encryption/mobile-device-key-auth-session'
import { createStableLogicalRpcClient } from '../../transport/connection/stable-logical-rpc-client'
import { skipsDirectEndpoint } from '../../transport/connection/undialable-direct-endpoint'
import { directPathForEndpoint } from '../../transport/relay/mobile-direct-endpoint-probe'
import { createRpcPodChat, podConnectionPath } from '../adapters/rpc-pod-chat'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'

// No endpoint supervisor here: the background socket must have no way to migrate to Relay.
export function openPodDirectAlerts(selected: HostProfile, previous: RpcClient) {
  const hosts = peekHosts()
  const host = hosts ? hosts.find((candidate) => candidate.id === selected.id) : selected
  if (
    !host ||
    host.publicKeyB64 !== selected.publicKeyB64 ||
    podConnectionPath(previous, host.endpoint) !== 'direct' ||
    skipsDirectEndpoint(host)
  ) {
    return null
  }
  const { endpoint, deviceToken, publicKeyB64, id } = host
  const socket = connect(endpoint, deviceToken, publicKeyB64, {
    hostId: id,
    previouslyConnected: true,
    prepareDeviceKeyAuth: (allowDeviceKey) =>
      prepareMobileDeviceKeyAuthSession({ hostId: id, allowDeviceKey, deviceToken })
  })
  const client = createStableLogicalRpcClient(socket, directPathForEndpoint(endpoint))
  return {
    facade: createRpcPodChat({ client, host }),
    release: () => client.close()
  }
}
