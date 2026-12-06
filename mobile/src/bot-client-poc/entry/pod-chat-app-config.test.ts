import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { extractPairingCodeFromUrl } from '../../pairing/pairing'

type AppConfig = {
  name?: string
  scheme?: string
  android?: { package?: string; googleServicesFile?: string }
  ios?: {
    bundleIdentifier?: string
    googleServicesFile?: string
    entitlements?: unknown
    infoPlist?: Record<string, unknown>
  }
  plugins?: unknown[]
}

/** Every string under a permission key (Info.plist purpose strings, plugin permission options). */
function permissionTexts(config: AppConfig): string[] {
  const texts: string[] = []
  const collect = (options: unknown) => {
    if (options && typeof options === 'object' && !Array.isArray(options)) {
      for (const [key, value] of Object.entries(options)) {
        if (/(UsageDescription|Permission)$/.test(key) && typeof value === 'string') {
          texts.push(value)
        }
      }
    }
  }
  collect(config.ios?.infoPlist)
  for (const plugin of config.plugins ?? []) {
    if (Array.isArray(plugin)) {
      collect(plugin[1])
    }
  }
  return texts
}

/** The plugins with their permission strings left out, to compare everything else. */
function withoutPermissionTexts(plugins: unknown[] | undefined): unknown[] {
  return (plugins ?? []).map((plugin) =>
    Array.isArray(plugin) && plugin[1] && typeof plugin[1] === 'object'
      ? [
          plugin[0],
          Object.fromEntries(
            Object.entries(plugin[1]).filter(([key]) => !/(UsageDescription|Permission)$/.test(key))
          )
        ]
      : plugin
  )
}

// app.config.js is the file Expo runs: load it natively, as Expo does, with the env of each case.
const require = createRequire(import.meta.url)
const appJson: { expo: AppConfig } = JSON.parse(
  readFileSync(new URL('../../../app.json', import.meta.url), 'utf8')
)
const appConfig: (context: { config: AppConfig }) => AppConfig = require('../../../app.config.js')

function resolved(flag: string | undefined): AppConfig {
  const before = process.env.EXPO_PUBLIC_ORCA_POD_CHAT
  if (flag === undefined) {
    delete process.env.EXPO_PUBLIC_ORCA_POD_CHAT
  } else {
    process.env.EXPO_PUBLIC_ORCA_POD_CHAT = flag
  }
  try {
    return appConfig({ config: structuredClone(appJson.expo) })
  } finally {
    if (before === undefined) {
      delete process.env.EXPO_PUBLIC_ORCA_POD_CHAT
    } else {
      process.env.EXPO_PUBLIC_ORCA_POD_CHAT = before
    }
  }
}

describe('app.config.js', () => {
  it('leaves the official app as it is without the flag', () => {
    for (const flag of [undefined, '', '0', 'true']) {
      const config = resolved(flag)
      expect(config.name).toBe('Orca')
      expect(config.scheme).toBe('orca')
      expect(config.android?.package).toBe('dev.orca.app')
      expect(config.android?.googleServicesFile).toBe('./google-services.json')
      expect(config.ios?.bundleIdentifier).toBe('com.stably.orca.mobile')
    }
  })

  it('builds PodChat beside it with EXPO_PUBLIC_ORCA_POD_CHAT=1, without the official Firebase config', () => {
    const official = resolved(undefined)
    const podChat = resolved('1')
    expect(podChat).toMatchObject({
      name: 'PodChat',
      scheme: 'podchat',
      android: { package: 'dev.esp9.podchat' },
      ios: { bundleIdentifier: 'dev.esp9.podchat' }
    })
    expect(podChat.android).not.toHaveProperty('googleServicesFile')
    // Everything else (plugins, entitlements, permissions) stays the official app's.
    expect(withoutPermissionTexts(podChat.plugins)).toEqual(
      withoutPermissionTexts(official.plugins)
    )
    expect(podChat.ios?.entitlements).toEqual(official.ios?.entitlements)
  })

  it('names PodChat, not Orca, in the OS permission prompts of a PodChat build only', () => {
    const official = permissionTexts(resolved(undefined))
    const podChat = permissionTexts(resolved('1'))
    expect(official.length).toBeGreaterThan(0)
    expect(official.some((text) => /\bOrca\b/.test(text))).toBe(true)
    expect(podChat).toHaveLength(official.length)
    expect(podChat.some((text) => /\bOrca\b/.test(text))).toBe(false)
    expect(podChat).toEqual(official.map((text) => text.replace(/\bOrca\b/g, 'PodChat')))
    expect(podChat).toContain('Allow PodChat to use the camera for QR code scanning.')
  })
})

describe('after pairing', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.resetModules()
  })

  it('goes home (which redirects to /podchat) in a PodChat build, and on as before otherwise', async () => {
    vi.stubEnv('EXPO_PUBLIC_ORCA_POD_CHAT', '1')
    vi.resetModules()
    const podChat = await import('../../onboarding/mobile-onboarding-plan')
    expect(podChat.mobileOnboardingDestination(['notifications'], 'h1')).toBe('/')

    vi.stubEnv('EXPO_PUBLIC_ORCA_POD_CHAT', '')
    vi.resetModules()
    const official = await import('../../onboarding/mobile-onboarding-plan')
    expect(official.mobileOnboardingDestination([], 'h1')).toBe('/h/h1')
    expect(official.mobileOnboardingDestination(['notifications'], 'h1')).toMatchObject({
      pathname: '/mobile-onboarding'
    })
  })

  it("reads the desktop's orca://pair QR code whatever the app's own scheme is", () => {
    expect(extractPairingCodeFromUrl('orca://pair?code=abc123')).toBe('abc123')
    expect(extractPairingCodeFromUrl('podchat://pair?code=abc123')).toBeNull()
  })
})
