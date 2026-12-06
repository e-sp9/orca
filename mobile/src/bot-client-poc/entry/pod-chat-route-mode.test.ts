import { afterEach, describe, expect, it, vi } from 'vitest'
import { podChatRouteMode } from './pod-chat-route-mode'

describe('/podchat', () => {
  it('goes home in an official build, whatever the link says', () => {
    for (const demoEnabled of [false, true]) {
      for (const demoParam of [undefined, '1', '0']) {
        expect(podChatRouteMode({ entryEnabled: false, demoEnabled, demoParam })).toBe('home')
      }
    }
  })

  it('opens the paired desktop in a PodChat release, even from a ?demo=1 link', () => {
    for (const demoParam of [undefined, '1', '0', 'true', ['1', '1']]) {
      expect(podChatRouteMode({ entryEnabled: true, demoEnabled: false, demoParam })).toBe('paired')
    }
  })

  it('runs the demo only where the build allows it and the link asks for exactly demo=1', () => {
    expect(podChatRouteMode({ entryEnabled: true, demoEnabled: true, demoParam: '1' })).toBe('demo')
    for (const demoParam of [undefined, '0', 'true', ['1']]) {
      expect(podChatRouteMode({ entryEnabled: true, demoEnabled: true, demoParam })).toBe('paired')
    }
  })
})

describe('build switches', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    vi.resetModules()
  })

  async function flags(env: Record<string, string>, dev: boolean | undefined) {
    vi.stubEnv('EXPO_PUBLIC_ORCA_POD_CHAT', env.EXPO_PUBLIC_ORCA_POD_CHAT ?? '')
    vi.stubEnv('EXPO_PUBLIC_ORCA_POD_CHAT_DEMO', env.EXPO_PUBLIC_ORCA_POD_CHAT_DEMO ?? '')
    vi.stubGlobal('__DEV__', dev)
    vi.resetModules()
    return import('./pod-chat-entry-flag')
  }

  it('leaves the demo off in a release built with EXPO_PUBLIC_ORCA_POD_CHAT=1 alone', async () => {
    const release = await flags({ EXPO_PUBLIC_ORCA_POD_CHAT: '1' }, false)
    expect(release.POD_CHAT_ENTRY_ENABLED).toBe(true)
    expect(release.POD_CHAT_DEMO_ENABLED).toBe(false)
    const unset = await flags({ EXPO_PUBLIC_ORCA_POD_CHAT: '1' }, undefined)
    expect(unset.POD_CHAT_DEMO_ENABLED).toBe(false)
  })

  it('turns the demo on with its own switch, or in a development build', async () => {
    const asked = await flags(
      { EXPO_PUBLIC_ORCA_POD_CHAT: '1', EXPO_PUBLIC_ORCA_POD_CHAT_DEMO: '1' },
      false
    )
    expect(asked.POD_CHAT_DEMO_ENABLED).toBe(true)
    const dev = await flags({ EXPO_PUBLIC_ORCA_POD_CHAT: '1' }, true)
    expect(dev.POD_CHAT_DEMO_ENABLED).toBe(true)
    const other = await flags(
      { EXPO_PUBLIC_ORCA_POD_CHAT: '1', EXPO_PUBLIC_ORCA_POD_CHAT_DEMO: 'true' },
      false
    )
    expect(other.POD_CHAT_DEMO_ENABLED).toBe(false)
  })
})
