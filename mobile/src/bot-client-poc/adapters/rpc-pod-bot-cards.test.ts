import { expect, it, vi } from 'vitest'
import { createFakeRpcClient } from '../../mobile-web-shell/test-support/bridge-host-test-fakes'
import { fakeRpcClient } from './pod-fake-rpc-client.test-fixture'
import { rpcPodBotCards } from './rpc-pod-bot-cards'

type Method = {
  name: string
  params: { parse(value: unknown): unknown }
  handler(params: unknown, context: unknown): Promise<unknown>
}
vi.mock('@orca/test-host/main/bots/bot-chat-session', () => ({
  runtimeBotChats: () => {
    throw new Error('Unexpected second kickoff')
  }
}))
const { BOT_CREATE_METHOD: method } = await vi.importActual<{ BOT_CREATE_METHOD: Method }>(
  '@orca/test-host/main/runtime/rpc/methods/bots-create'
)

const { WEBHOOK_METHODS } = await vi.importActual<{ WEBHOOK_METHODS: Method[] }>(
  '@orca/test-host/main/runtime/rpc/methods/webhooks'
)
const hookId = 'wh_DemoCardOnly0001'
const demo = 'https://example.invalid/webhook/demo-only'
const card = {
  hookId,
  botId: 'coach',
  state: 'live',
  automationName: '通知',
  url: 'https://example.invalid/webhook'
}
const write = async () => true
const wanted = () => true

it('runs both desktop method schemas and handlers and only discloses to the current clipboard on tap', async () => {
  const runtime = {
    getWebhooks: () => ({
      card: (id: string) => ({ ...card, hookId: id }),
      reveal: (id: string) => ({ url: id === hookId ? demo : '', key: 'demo-only' })
    })
  }
  const { client, calls, switchConnection } = fakeRpcClient(
    Object.fromEntries(
      WEBHOOK_METHODS.map((method) => [
        method.name,
        (params: unknown) => method.handler(method.params.parse(params), { runtime })
      ])
    )
  )
  const { webhook } = rpcPodBotCards(client)
  const written: string[] = []
  const copy = {
    wanted,
    write: async (value: string) => {
      written.push(value)
      return true
    }
  }
  expect(await webhook('coach', hookId)).toEqual({ status: 'ready', name: '通知' })
  expect(await webhook('other', hookId, copy)).toEqual({ status: 'denied' })
  expect(calls.map((c) => c.method)).toEqual(['webhooks.card', 'webhooks.card'])
  expect(await webhook('coach', hookId, copy)).toEqual({ status: 'copied' })
  expect(await webhook('coach', hookId, { wanted, write: async () => false })).toEqual({
    status: 'clipboard'
  })
  const stale = webhook('coach', hookId, copy)
  switchConnection()
  expect(await stale).toEqual({ status: 'offline' })
  expect(written).toEqual([demo])
})

it.each([
  ['permission_denied', 'denied'],
  ['webhook_not_found', 'gone'],
  ['host_offline', 'offline'],
  ['forbidden', 'failed'],
  ['method_not_found', 'update'],
  ['webhooks_unavailable', 'unavailable']
])('never returns host text for %s', async (code, status) => {
  const client = createFakeRpcClient()
  const result = rpcPodBotCards(client).webhook('coach', hookId, { wanted, write })
  client.requests[0].resolve({ id: '1', ok: true, result: card })
  await Promise.resolve()
  client.requests[1].resolve({ id: '2', ok: false, error: { code, message: demo } })
  expect(await result).toEqual({ status })
})

it('does not write after leaving the chat or while disconnected', async () => {
  const client = createFakeRpcClient()
  const cards = rpcPodBotCards(client)
  let open = true
  const copy = cards.webhook('coach', hookId, { wanted: () => open, write })
  client.requests[0].resolve({ id: '1', ok: true, result: card })
  await Promise.resolve()
  open = false
  client.requests[1].resolve({ id: '2', ok: true, result: { url: demo } })
  expect(await copy).toEqual({ status: 'offline' })
  client.getState = () => 'disconnected'
  expect(await cards.webhook('coach', hookId, { wanted, write })).toEqual({ status: 'offline' })
})

it.each([undefined, 'claude'] as const)(
  'creates with the original proposal identity and requested agent %s',
  async (agent) => {
    const bot = {
      id: 'new',
      name: 'Demo',
      folder: 'demo',
      folderWorkspaceId: 'test',
      avatar: null,
      paused: false,
      agent: 'claude',
      notifications: { needsPermission: true, taskComplete: true, couldNotFinish: true },
      members: [],
      slack: null,
      linear: null,
      github: null,
      google: false
    }
    const runtime = {
      bots: {
        assertEnabled: () => {},
        list: () => [{ id: 'coach' }],
        createFromOffer: (input: { fromOffer: unknown }) => {
          expect(input.fromOffer).toEqual({ botId: 'coach', offerId: 'first' })
          return { existing: true, bot }
        }
      }
    }
    const { client, calls } = fakeRpcClient({
      'bots.agentChoices': () => ({ agents: ['claude'] }),
      [method.name]: (params) =>
        method.handler(method.params.parse(params), {
          runtime,
          caller: { kind: 'paired-device', deviceId: 'demo' }
        })
    })
    expect(
      await rpcPodBotCards(client).create(
        {
          botId: 'coach',
          offerId: 'first',
          offeredAt: 1,
          proposal: { name: 'Demo', purpose: 'Demo', agent }
        },
        'claude',
        wanted
      )
    ).toBe('created')
    expect(calls.map((call) => call.method)).toEqual(
      agent ? ['bots.agentChoices', 'bots.create'] : ['bots.create']
    )
  }
)

it.each([
  ['absent', { agents: ['codex'] }],
  ['disabled', { agents: ['claude'], unavailable: { claude: 'off' } }],
  ['not installed', { agents: ['claude'], unavailable: { claude: 'not-installed' } }],
  ['read failed', undefined]
] as const)(
  'defers to the desktop without creating when the requested agent is %s',
  async (_reason, choices) => {
    const { client, calls } = fakeRpcClient(choices ? { 'bots.agentChoices': () => choices } : {})
    expect(
      await rpcPodBotCards(client).create(
        {
          botId: 'coach',
          offerId: 'first',
          offeredAt: 1,
          proposal: { name: 'Demo', purpose: 'Demo', agent: 'claude' }
        },
        'codex',
        wanted
      )
    ).toBe('review')
    expect(calls.map((call) => call.method)).toEqual(['bots.agentChoices'])
  }
)

it('does not create with agent choices from a previous connection', async () => {
  const { client, calls, switchConnection } = fakeRpcClient({
    'bots.agentChoices': () => {
      switchConnection()
      return { agents: ['claude'] }
    }
  })
  expect(
    await rpcPodBotCards(client).create(
      {
        botId: 'coach',
        offerId: 'first',
        offeredAt: 1,
        proposal: { name: 'Demo', purpose: 'Demo', agent: 'claude' }
      },
      'claude',
      wanted
    )
  ).toBe('review')
  expect(calls.map((call) => call.method)).toEqual(['bots.agentChoices'])
})

it.each([
  ['webhook_not_found', 'gone'],
  ['webhooks_unavailable', 'unavailable']
])('recognizes %s even when the dispatcher wraps the host error', async (message, status) => {
  const client = createFakeRpcClient()
  const result = rpcPodBotCards(client).webhook('coach', hookId, { wanted, write })
  client.requests[0].resolve({
    id: '1',
    ok: false,
    error: { code: 'runtime_error', message }
  })
  expect(await result).toEqual({ status })
})
