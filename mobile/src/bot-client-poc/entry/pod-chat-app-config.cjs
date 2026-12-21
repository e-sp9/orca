// PodChat installs beside Orca with its own app identity, artwork and localized permission prompts.
// The official Firebase config names only dev.orca.app, and PodChat does not register push tokens.
// Users see it as Sabo; the package, bundle ID, scheme and slug keep the podchat name, so a new
// build installs over an earlier one and keeps its pairing, pins and sections.
const POD_CHAT_APP_ID = 'dev.esp9.podchat'
const POD_CHAT_NAME = 'Sabo'

// Sabo's A-1 Aero Sweep mark (a tapered wing over its wake) for the app icon, the Android adaptive
// icon, the launch screen and the Android notification icon.
const POD_CHAT_ASSETS = './src/bot-client-poc/assets'
const POD_CHAT_LOCALES = './src/bot-client-poc/locales'
/** Sabo's near-black, behind the icon's white wing. */
const POD_CHAT_ICON_BACKGROUND = '#0A0B0E'
/** The launch screen follows the system theme: the app's white canvas, or the icon's near-black. */
const POD_CHAT_SPLASH_BACKGROUND = '#FFFFFF'
const POD_CHAT_SPLASH_DARK_BACKGROUND = POD_CHAT_ICON_BACKGROUND

// iOS Info.plist purpose strings and the Expo plugins' permission options.
const PERMISSION_TEXT_KEY = /(UsageDescription|Permission)$/

function podChatEnabled(env) {
  return env.EXPO_PUBLIC_ORCA_POD_CHAT === '1'
}

function podChatPermissionText(text) {
  return text.replace(/\bOrca\b/g, POD_CHAT_NAME)
}

/** A copy of `options` whose permission strings name Sabo; other keys untouched. */
function withPodChatPermissionTexts(options) {
  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    return options
  }
  const renamed = { ...options }
  for (const [key, value] of Object.entries(options)) {
    if (PERMISSION_TEXT_KEY.test(key) && typeof value === 'string') {
      renamed[key] = podChatPermissionText(value)
    }
  }
  return renamed
}

/** expo-splash-screen's options for PodChat, whole, so no official image or colour carries over. */
function podChatSplashScreenOptions() {
  return {
    image: `${POD_CHAT_ASSETS}/splash-icon.png`,
    backgroundColor: POD_CHAT_SPLASH_BACKGROUND,
    dark: {
      image: `${POD_CHAT_ASSETS}/splash-icon-dark.png`,
      backgroundColor: POD_CHAT_SPLASH_DARK_BACKGROUND
    }
  }
}

/** A plugin entry with PodChat's permission strings and artwork. */
function withPodChatPlugin(plugin) {
  const name = Array.isArray(plugin) ? plugin[0] : plugin
  if (name === 'expo-splash-screen') {
    return [name, podChatSplashScreenOptions()]
  }
  if (!Array.isArray(plugin) || plugin.length !== 2) {
    return plugin
  }
  const options = withPodChatPermissionTexts(plugin[1])
  return name === 'expo-notifications' && options && typeof options === 'object'
    ? [name, { ...options, icon: `${POD_CHAT_ASSETS}/notification-icon.png` }]
    : [name, options]
}

function withPodChatAppConfig(config, env = process.env) {
  if (!podChatEnabled(env)) {
    return config
  }
  const android = {
    ...config.android,
    package: POD_CHAT_APP_ID,
    adaptiveIcon: {
      foregroundImage: `${POD_CHAT_ASSETS}/adaptive-icon.png`,
      backgroundColor: POD_CHAT_ICON_BACKGROUND
    }
  }
  delete android.googleServicesFile
  const ios = {
    ...config.ios,
    bundleIdentifier: POD_CHAT_APP_ID,
    ...(config.ios && config.ios.infoPlist
      ? { infoPlist: withPodChatPermissionTexts(config.ios.infoPlist) }
      : {})
  }
  delete ios.googleServicesFile
  const plugins = Array.isArray(config.plugins)
    ? config.plugins.map(withPodChatPlugin)
    : config.plugins
  const locales = Object.fromEntries(
    Object.keys(config.locales ?? {}).map((locale) => [
      locale,
      `${POD_CHAT_LOCALES}/${locale}.json`
    ])
  )
  return {
    ...config,
    name: POD_CHAT_NAME,
    slug: 'podchat',
    scheme: 'podchat',
    locales,
    icon: `${POD_CHAT_ASSETS}/icon.png`,
    // The legacy top-level launch screen, kept only while the official config still has one.
    ...(config.splash
      ? {
          splash: {
            image: `${POD_CHAT_ASSETS}/splash-icon.png`,
            resizeMode: 'contain',
            backgroundColor: POD_CHAT_SPLASH_BACKGROUND
          }
        }
      : {}),
    android,
    ios,
    plugins: [
      ...(plugins ?? []),
      './src/bot-client-poc/entry/with-sabo-keepalive.cjs',
      './src/bot-client-poc/entry/with-sabo-health-connect.cjs',
      './src/bot-client-poc/entry/with-sabo-speech.cjs'
    ]
  }
}

module.exports = { POD_CHAT_APP_ID, podChatEnabled, podChatPermissionText, withPodChatAppConfig }
