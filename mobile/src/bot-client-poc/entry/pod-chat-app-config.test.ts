import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { inflateSync } from 'node:zlib'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { extractPairingCodeFromUrl } from '../../pairing/pairing'

type AppConfig = {
  name?: string
  slug?: string
  scheme?: string
  locales?: Record<string, string>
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

/** A PNG's chunk names and its inflated image data. */
function readPng(path: string): { bytes: Buffer; chunks: string[]; raw: Buffer } {
  const bytes = readFileSync(new URL(path, MOBILE_ROOT))
  const chunks: string[] = []
  const imageData: Buffer[] = []
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const length = bytes.readUInt32BE(offset)
    const chunk = bytes.toString('ascii', offset + 4, offset + 8)
    chunks.push(chunk)
    if (chunk === 'IDAT') {
      imageData.push(bytes.subarray(offset + 8, offset + 8 + length))
    }
    offset += length + 12
  }
  return { bytes, chunks, raw: inflateSync(Buffer.concat(imageData)) }
}

function expectPng(path: string, size: number, colorType: 2 | 6): void {
  const { bytes, chunks, raw } = readPng(path)
  expect(bytes.subarray(0, 8).toString('hex'), path).toBe('89504e470d0a1a0a')
  expect(bytes.readUInt32BE(8), path).toBe(13)
  expect(bytes.toString('ascii', 12, 16), path).toBe('IHDR')
  expect(bytes.readUInt32BE(16), path).toBe(size)
  expect(bytes.readUInt32BE(20), path).toBe(size)
  expect(bytes[25], path).toBe(colorType)
  expect(chunks, path).not.toContain('tRNS')
  if (colorType === 6) {
    expect(bytes[24], path).toBe(8)
    expect(bytes[28], path).toBe(0)
    // The first pixel has no neighbors, so PNG row filters leave its alpha byte unchanged.
    expect(raw[4], path).toBe(0)
  }
}

/** The pixels of an 8-bit, non-interlaced RGB or RGBA PNG, with its row filters undone. */
function decodePng(path: string): { size: number; channels: number; pixels: Uint8Array } {
  const { bytes, raw } = readPng(path)
  const size = bytes.readUInt32BE(16)
  const channels = bytes[25] === 6 ? 4 : 3
  const stride = size * channels
  const pixels = new Uint8Array(size * stride)
  for (let y = 0; y < size; y++) {
    const filter = raw[y * (stride + 1)]
    for (let x = 0; x < stride; x++) {
      const at = y * stride + x
      const left = x >= channels ? pixels[at - channels] : 0
      const up = y > 0 ? pixels[at - stride] : 0
      const upLeft = x >= channels && y > 0 ? pixels[at - stride - channels] : 0
      let predictor = 0
      if (filter === 1) {
        predictor = left
      } else if (filter === 2) {
        predictor = up
      } else if (filter === 3) {
        predictor = (left + up) >> 1
      } else if (filter === 4) {
        const estimate = left + up - upLeft
        const [toLeft, toUp, toUpLeft] = [left, up, upLeft].map((n) => Math.abs(estimate - n))
        predictor = toLeft <= toUp && toLeft <= toUpLeft ? left : toUp <= toUpLeft ? up : upLeft
      }
      pixels[at] = (raw[y * (stride + 1) + 1 + x] + predictor) & 0xff
    }
  }
  return { size, channels, pixels }
}

function hexColor(rgb: ArrayLike<number>): string {
  return `#${Array.from(rgb, (n) => n.toString(16).padStart(2, '0').toUpperCase()).join('')}`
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
    const apsEnvironment =
      process.env.ORCA_IOS_APS_ENVIRONMENT === 'production' ? 'production' : 'development'
    const official = {
      ...appJson.expo,
      buildCacheProvider: { plugin: './scripts/native-build-cache.cjs' },
      ios: {
        ...appJson.expo.ios,
        entitlements: { 'aps-environment': apsEnvironment }
      },
      plugins: appJson.expo.plugins?.map((plugin) =>
        plugin === 'expo-notifications'
          ? [
              'expo-notifications',
              {
                enableBackgroundRemoteNotifications: true,
                mode: apsEnvironment,
                icon: './assets/notification-icon.png'
              }
            ]
          : plugin
      )
    }
    for (const flag of [undefined, '', '0', 'true']) {
      expect(resolved(flag)).toEqual(official)
    }
    // Without the flag the PodChat step hands back the very config it was given.
    const config = structuredClone(appJson.expo)
    for (const flag of [undefined, '', '0', 'true']) {
      expect(withPodChatAppConfig(config, { EXPO_PUBLIC_ORCA_POD_CHAT: flag })).toBe(config)
      expect(config).toEqual(appJson.expo)
    }
  })

  it('builds PodChat beside it with EXPO_PUBLIC_ORCA_POD_CHAT=1, without the official Firebase config', () => {
    const official = resolved(undefined)
    const podChat = resolved('1')
    expect(podChat).toMatchObject({
      name: 'Sabo',
      slug: 'podchat',
      scheme: 'podchat',
      android: { package: 'dev.esp9.podchat' },
      ios: { bundleIdentifier: 'dev.esp9.podchat' }
    })
    expect(podChat.android).not.toHaveProperty('googleServicesFile')
    expect(podChat).not.toHaveProperty('extra.eas.projectId')
    // Everything else (plugins, entitlements) stays the official app's.
    expect(withoutPodChatOptions(podChat.plugins)).toEqual(withoutPodChatOptions(official.plugins))
    expect(podChat.ios?.entitlements).toEqual(official.ios?.entitlements)
  })

  it('shows the name Sabo, but keeps the podchat IDs so a new build installs over an earlier one', () => {
    const podChat = resolved('1')
    expect(podChat.name).toBe('Sabo')
    expect(JSON.stringify(podChat)).not.toContain('PodChat')
    expect({
      slug: podChat.slug,
      scheme: podChat.scheme,
      androidPackage: podChat.android?.package,
      iosBundleIdentifier: podChat.ios?.bundleIdentifier
    }).toEqual({
      slug: 'podchat',
      scheme: 'podchat',
      androidPackage: 'dev.esp9.podchat',
      iosBundleIdentifier: 'dev.esp9.podchat'
    })
  })

  it('leaves the Firebase config out of a PodChat build on both platforms', () => {
    const podChat = resolved('1')
    expect(podChat.android).not.toHaveProperty('googleServicesFile')
    expect(podChat.ios).not.toHaveProperty('googleServicesFile')
    expect(JSON.stringify(podChat)).not.toMatch(/google-services|GoogleService-Info/)

    // An iOS Firebase config is dropped too, and the config it came from is left as it was.
    const official = structuredClone(appJson.expo)
    official.ios = { ...official.ios, googleServicesFile: './GoogleService-Info.plist' }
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
          backgroundColor: '#0A0B0E'
        }
      }
    })
    expect(podChat.android?.adaptiveIcon).not.toHaveProperty('monochromeImage')
    expect(pluginOptions(podChat, 'expo-splash-screen')).toEqual({
      image: './src/bot-client-poc/assets/splash-icon.png',
      backgroundColor: '#FFFFFF',
      dark: {
        image: './src/bot-client-poc/assets/splash-icon-dark.png',
        backgroundColor: '#0A0B0E'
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
    expectPng(`${PODCHAT_ASSETS}icon.png`, 1024, 2)
    for (const file of ['adaptive-icon.png', 'splash-icon.png', 'splash-icon-dark.png']) {
      expectPng(`${PODCHAT_ASSETS}${file}`, 1024, 6)
    }
    expectPng(`${PODCHAT_ASSETS}notification-icon.png`, 96, 6)
  })

  it("sets the icon's mark on the same near-black the Android adaptive icon is drawn over", () => {
    const { size, channels, pixels } = decodePng(`${PODCHAT_ASSETS}icon.png`)
    const background = resolved('1').android?.adaptiveIcon?.backgroundColor
    expect(background).toBe('#0A0B0E')
    for (const [x, y] of [
      [0, 0],
      [size - 1, 0],
      [0, size - 1],
      [size - 1, size - 1]
    ]) {
      const at = (y * size + x) * channels
      expect(hexColor(pixels.subarray(at, at + 3))).toBe(background)
    }
  })

  it("keeps the adaptive icon's mark inside the 66dp circle no launcher mask cuts", () => {
    const { size, channels, pixels } = decodePng(`${PODCHAT_ASSETS}adaptive-icon.png`)
    // The foreground layer is 108dp square; every launcher mask shows at least its central 66dp.
    const safeRadius = (size * 33) / 108
    let farthest = 0
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (pixels[(y * size + x) * channels + 3] > 0) {
          farthest = Math.max(farthest, Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2))
        }
      }
    }
    expect(farthest).toBeLessThan(safeRadius)
    // ...and fills most of it, rather than shrinking to a speck on the launcher.
    expect(farthest).toBeGreaterThan(safeRadius * 0.8)
  })

  it('draws the notification icon in white, its shape in the alpha channel alone', () => {
    const { channels, pixels } = decodePng(`${PODCHAT_ASSETS}notification-icon.png`)
    let coloured = 0
    const alphas = new Set<number>()
    for (let at = 0; at < pixels.length; at += channels) {
      if (pixels[at] !== 255 || pixels[at + 1] !== 255 || pixels[at + 2] !== 255) {
        coloured++
      }
      alphas.add(pixels[at + 3])
    }
    expect(coloured).toBe(0)
    expect(alphas.has(0) && alphas.has(255)).toBe(true)
  })

  it('uses Sabo permission prompts in every supported iOS locale', () => {
    const official = appJson.expo.locales ?? {}
    const podChat = resolved('1').locales ?? {}
    expect(Object.keys(podChat)).toHaveLength(11)
    expect(Object.keys(podChat).sort()).toEqual(Object.keys(official).sort())
    for (const [locale, path] of Object.entries(podChat)) {
      expect(path).toBe(`./src/bot-client-poc/locales/${locale}.json`)
      const json = readFileSync(new URL(path, MOBILE_ROOT), 'utf8')
      const localized: { ios: Record<string, string> } = JSON.parse(json)
      const source = JSON.parse(readFileSync(new URL(official[locale], MOBILE_ROOT), 'utf8'))
      expect(Object.keys(localized.ios).sort()).toEqual(Object.keys(source.ios).sort())
      expect(JSON.stringify(localized), path).not.toMatch(/orca/i)
      expect(JSON.stringify(localized), path).not.toContain('PodChat')
      for (const value of Object.values(localized.ios)) {
        expect(value, path).toContain('Sabo')
      }
    }
  })

  it('names Sabo, not Orca, in the OS permission prompts of a PodChat build only', () => {
    const official = permissionTexts(resolved(undefined))
    const podChat = permissionTexts(resolved('1'))
    expect(official.length).toBeGreaterThan(0)
    expect(official.some((text) => /\bOrca\b/.test(text))).toBe(true)
    expect(podChat).toHaveLength(official.length)
    expect(podChat.some((text) => /\bOrca\b/.test(text))).toBe(false)
    expect(podChat).toEqual(official.map((text) => text.replace(/\bOrca\b/g, 'Sabo')))
    expect(podChat).toContain('Allow Sabo to use the camera for QR code scanning.')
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
