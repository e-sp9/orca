// @vitest-environment happy-dom
import { Pressable, TextInput } from 'react-native'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import type { PodHealthStatus } from '../core/pod-health-model'
import { healthJa as copy } from '../locales/pod-health-ja'
import { previewHealth } from '../web-preview/preview-health'
import { PodHealthConnectSection } from './PodHealthConnectSection'
import { PodHealthProvider, type HealthContextValue } from './pod-health-context'
import { PodGroupRow } from './PodSettingsGroup'

vi.mock('react-native', () => vi.importActual('react-native-web'))
vi.mock('react-native-svg', () => import('../web-preview/react-native-svg-preview-shim'))

let tree: ReactTestRenderer
afterEach(async () => {
  await act(async () => tree?.unmount())
})

async function mount(mode: string, override: Partial<HealthContextValue> = {}) {
  const bridge = previewHealth(mode)
  if (!bridge) {
    throw new Error('Missing preview')
  }
  await act(async () => {
    tree = create(
      <PodHealthProvider value={{ bridge, ...override }}>
        <PodHealthConnectSection />
      </PodHealthProvider>
    )
  })
  return bridge
}

function button(id: string) {
  const node = tree.root
    .findAllByType(Pressable)
    .find((item) => item.props.testID === 'pod-health-' + id)
  if (!node) {
    throw new Error('Missing ' + id)
  }
  return node.props
}

async function press(id: string) {
  await act(async () => button(id).onPress())
}

const rows = () => tree.root.findAllByType(PodGroupRow).map((row) => row.props.testID)
const text = () => JSON.stringify(tree.toJSON())

const states: [string, string, boolean, string][] = [
  ['off', '', false, copy.off],
  ['saved', 'destination clear', false, copy.offSaved],
  ['unset', 'destination', true, copy.results.no_url],
  ['on', 'destination clear sync test', false, copy.sent('12/15 07:31', 1)],
  ['background', 'destination clear background sync test', false, copy.results.background_denied],
  ['foreground', 'destination clear sync test', false, copy.foreground],
  ['denied', 'destination clear settings', false, copy.results.no_permission],
  ['rejected', 'destination clear sync test', true, copy.results.rejected],
  ['install', 'settings', false, copy.install],
  ['unavailable', '', false, copy.results.unavailable],
  ['reset', '', false, copy.results.reset]
]

it.each(states)('renders the available controls in %s', async (mode, extra, editor, note) => {
  await mount(mode)
  expect(rows()).toEqual(
    ['enabled', ...(extra ? extra.split(' ') : [])].map((id) => 'pod-health-' + id)
  )
  expect(tree.root.findAllByType(TextInput).map((node) => node.props.testID)).toEqual(
    editor ? ['pod-health-url'] : []
  )
  expect(text()).toContain(note)
  expect(button('enabled').disabled).toBe(['install', 'unavailable'].includes(mode))
  if (extra.includes('clear')) {
    expect(button('destination').accessibilityLabel).toBe(copy.host('hooks.example.org'))
  }
})

it.each([
  ['https_required', copy.secure],
  ['invalid_url', copy.invalid]
])('reports %s and leaves the editor usable', async (code, message) => {
  const bridge = await mount('unset')
  vi.spyOn(bridge, 'saveWebhookUrl').mockRejectedValueOnce({ code })
  expect(button('save').accessibilityState.disabled).toBe(true)
  await act(async () => tree.root.findByType(TextInput).props.onChangeText('bad'))
  expect(button('save').accessibilityState.disabled).toBe(false)
  await press('save')
  expect(text()).toContain(message)
  expect(button('paste').accessibilityState.disabled).toBe(false)
})

it('can cancel or confirm removal without enabling sync', async () => {
  const bridge = await mount('saved')
  await press('clear')
  expect((await bridge.getStatus()).webhook).not.toBeNull()
  await press('cancel')
  expect(rows()).toContain('pod-health-clear')
  await press('clear')
  await press('confirm')
  expect(await bridge.getStatus()).toMatchObject({ enabled: false, webhook: null })
  expect(rows()).toEqual(['pod-health-enabled'])
})

it('ignores same-frame taps until cancellation and then accepts the next tap', async () => {
  const bridge = await mount('off')
  let cancel!: () => void
  const pending = new Promise<PodHealthStatus>((_, reject) => {
    cancel = () => reject({ code: 'cancelled' })
  })
  const enable = vi.spyOn(bridge, 'enable').mockReturnValueOnce(pending)
  const tap = button('enabled').onPress
  await act(async () => {
    tap()
    tap()
  })
  expect(enable).toHaveBeenCalledTimes(1)
  expect(button('enabled').disabled).toBe(true)
  await act(async () => cancel())
  expect(button('enabled').disabled).toBe(false)
  await press('enabled')
  expect(button('enabled').accessibilityState.checked).toBe(true)
})

it('keeps a foreground sync result when the initial status arrives late', async () => {
  const bridge = previewHealth('off')!
  const stale = await bridge.getStatus()
  let finish!: (value: PodHealthStatus) => void
  bridge.getStatus = () =>
    new Promise((resolve) => {
      finish = resolve
    })
  let receive!: (value: PodHealthStatus) => void
  await mount('off', {
    bridge,
    subscribe(listener) {
      receive = listener
      return () => {}
    }
  })
  await act(async () => receive(await bridge.enable()))
  await act(async () => finish(stale))
  expect(button('enabled').accessibilityState.checked).toBe(true)
})
