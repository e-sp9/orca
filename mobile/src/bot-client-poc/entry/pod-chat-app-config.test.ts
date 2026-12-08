import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { extractPairingCodeFromUrl } from '../../pairing/pairing'

type AppConfig = {
  name?: string
  scheme?: string
  icon?: string
  splash?: Record<string, unknown>
  android?: {
    package?: string
    googleServicesFile?: string
    adaptiveIcon?: Record<string, unknown>
  }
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

// The plugin options a PodChat build rewrites: permission strings, and the launch screen and
// notification artwork.
const PODCHAT_OPTION_KEY = /(UsageDescription|Permission)$|^(icon|image|backgroundColor|dark)$/

/** The plugins with the options PodChat rewrites left out, to compare everything else. */
function withoutPodChatOptions(plugins: unknown[] | undefined): unknown[] {
  return (plugins ?? []).map((plugin) =>
    Array.isArray(plugin) && plugin[1] && typeof plugin[1] === 'object'
      ? [
          plugin[0],
          Object.fromEntries(
            Object.entries(plugin[1]).filter(([key]) => !PODCHAT_OPTION_KEY.test(key))
          )
        ]
      : plugin
  )
}

function pluginOptions(config: AppConfig, name: string): unknown {
  const entry = config.plugins?.find(
    (plugin) => (Array.isArray(plugin) ? plugin[0] : plugin) === name
  )
  return Array.isArray(entry) ? entry[1] : undefined
}

/** Every string in the config that names an image file. */
function imagePaths(value: unknown): string[] {
  if (typeof value === 'string') {
    return /\.(png|jpe?g|webp|gif|svg|ico)$/i.test(value) ? [value] : []
  }
  if (Array.isArray(value)) {
    return value.flatMap(imagePaths)
  }
  if (value && typeof value === 'object') {
    return Object.values(value).flatMap(imagePaths)
  }
  return []
}

// Config paths are relative to mobile/, where Expo runs.
const MOBILE_ROOT = new URL('../../../', import.meta.url)
const PODCHAT_ASSETS = './src/bot-client-poc/assets/'

/** A PNG's size and whether it has an alpha channel, from its IHDR chunk. */
function pngInfo(path: string): { width: number; height: number; alpha: boolean } {
  const bytes = readFileSync(new URL(path, MOBILE_ROOT))
  expect(bytes.subarray(1, 4).toString('ascii')).toBe('PNG')
  const colorType = bytes[25]
  return {
    width: bytes.readUInt32BE(16),
    height: bytes.readUInt32BE(20),
    alpha: colorType === 4 || colorType === 6
  }
}

// app.config.js is the file Expo runs: load it natively, as Expo does, with the env of each case.
const require = createRequire(import.meta.url)
const appJson: { expo: AppConfig } = JSON.parse(
  readFileSync(new URL('../../../app.json', import.meta.url), 'utf8')
)
const appConfig: (context: { config: AppConfig }) => AppConfig = require('../../../app.config.js')
const { withPodChatAppConfig } = require('./pod-chat-app-config.cjs') as {
  withPodChatAppConfig: (config: AppConfig, env: Record<string, string | undefined>) => AppConfig
}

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
    const official = resolved(undefined)
    for (const flag of [undefined, '', '0', 'true']) {
      const config = resolved(flag)
      expect(config).toEqual(official)
      expect(config.name).toBe('Orca')
      expect(config.scheme).toBe('orca')
      expect(config.android?.package).toBe('dev.orca.app')
      expect(config.android?.googleServicesFile).toBe('./google-services.json')
      expect(config.ios?.bundleIdentifier).toBe('com.stably.orca.mobile')
    }
    // The official artwork, exactly as app.json and app.config.js give it.
    expect(official.icon).toBe(appJson.expo.icon)
    expect(official.splash).toEqual(appJson.expo.splash)
    expect(official.android?.adaptiveIcon).toEqual(appJson.expo.android?.adaptiveIcon)
    expect(pluginOptions(official, 'expo-splash-screen')).toEqual(
      pluginOptions(appJson.expo, 'expo-splash-screen')
    )
    expect(pluginOptions(official, 'expo-notifications')).toMatchObject({
      icon: './assets/notification-icon.png'
    })
    // Without the flag the PodChat step hands back the very config it was given.
    const config = structuredClone(appJson.expo)
    for (const flag of [undefined, '', '0', 'true']) {
      expect(withPodChatAppConfig(config, { EXPO_PUBLIC_ORCA_POD_CHAT: flag })).toBe(config)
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
    // Everything else (plugins, entitlements) stays the official app's.
    expect(withoutPodChatOptions(podChat.plugins)).toEqual(withoutPodChatOptions(official.plugins))
    expect(podChat.ios?.entitlements).toEqual(official.ios?.entitlements)
  })

  it('leaves the Firebase config out of a PodChat build on both platforms', () => {
    const podChat = resolved('1')
    expect(podChat.android).not.toHaveProperty('googleServicesFile')
    expect(podChat.ios).not.toHaveProperty('googleServicesFile')
    expect(JSON.stringify(podChat)).not.toMatch(/google-services|GoogleService-Info/)

    // An iOS Firebase config is dropped too, and the config it came from is left as it was.
    const official: AppConfig = {
      ...structuredClone(appJson.expo),
      ios: { ...appJson.expo.ios, googleServicesFile: './GoogleService-Info.plist' }
    }
    const before = structuredClone(official)
    const built = withPodChatAppConfig(official, { EXPO_PUBLIC_ORCA_POD_CHAT: '1' })
    expect(built.android).not.toHaveProperty('googleServicesFile')
    expect(built.ios).not.toHaveProperty('googleServicesFile')
    expect(official).toEqual(before)
  })

  it("gives a PodChat build its own icons and launch screen, and none of the official app's", () => {
    const podChat = resolved('1')
    expect(JSON.stringify(podChat)).not.toContain('./assets/')
    expect(podChat).toMatchObject({
      icon: './src/bot-client-poc/assets/icon.png',
      splash: { image: './src/bot-client-poc/assets/splash-icon.png' },
      android: {
        adaptiveIcon: {
          foregroundImage: './src/bot-client-poc/assets/adaptive-icon.png',
          backgroundColor: '#0E0E0E'
        }
      }
    })
    expect(podChat.android?.adaptiveIcon).not.toHaveProperty('monochromeImage')
    expect(pluginOptions(podChat, 'expo-splash-screen')).toEqual({
      image: './src/bot-client-poc/assets/splash-icon.png',
      backgroundColor: '#FFFFFF',
      dark: {
        image: './src/bot-client-poc/assets/splash-icon-dark.png',
        backgroundColor: '#0B0B0C'
      }
    })
    expect(pluginOptions(podChat, 'expo-notifications')).toMatchObject({
      icon: './src/bot-client-poc/assets/notification-icon.png'
    })

    // Every image the config names is one of PodChat's, and is there to build with.
    const paths = imagePaths(podChat)
    expect(new Set(paths)).toEqual(
      new Set(
        [
          'icon.png',
          'adaptive-icon.png',
          'splash-icon.png',
          'splash-icon-dark.png',
          'notification-icon.png'
        ].map((file) => `${PODCHAT_ASSETS}${file}`)
      )
    )
    for (const path of paths) {
      expect(path.startsWith(PODCHAT_ASSETS)).toBe(true)
      expect(existsSync(new URL(path, MOBILE_ROOT)), path).toBe(true)
    }
  })

  it("draws PodChat's artwork at the sizes the stores and launchers expect", () => {
    // The App Store refuses an icon with an alpha channel; the others sit on a background colour.
    expect(pngInfo(`${PODCHAT_ASSETS}icon.png`)).toEqual({
      width: 1024,
      height: 1024,
      alpha: false
    })
    for (const file of ['adaptive-icon.png', 'splash-icon.png', 'splash-icon-dark.png']) {
      expect(pngInfo(`${PODCHAT_ASSETS}${file}`)).toEqual({
        width: 1024,
        height: 1024,
        alpha: true
      })
    }
    expect(pngInfo(`${PODCHAT_ASSETS}notification-icon.png`)).toEqual({
      width: 96,
      height: 96,
      alpha: true
    })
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
