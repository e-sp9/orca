// PodChat installs next to the official Orca app, so an EXPO_PUBLIC_ORCA_POD_CHAT=1 build takes its own
// name, application id and URL scheme. It also drops the Firebase config: the official
// google-services.json names only dev.orca.app (Gradle refuses any other package), and PodChat leaves
// push to the official app for now, so it never registers a push token. The OS permission prompts
// ("Allow Orca to …") name PodChat instead, and PodChat's own artwork replaces every official
// image; every other word and setting stays the official one.
// Without the flag the official config passes through untouched.
const POD_CHAT_APP_ID = 'dev.esp9.podchat'
const POD_CHAT_NAME = 'PodChat'

// PodChat's own geometric artwork (a chat bubble holding three bot shapes) for the app icon, the
// Android adaptive icon, the launch screen and the Android notification icon.
const POD_CHAT_ASSETS = './src/bot-client-poc/assets'
/** PodChat's ink, behind the icon's white bubble. */
const POD_CHAT_ICON_BACKGROUND = '#0E0E0E'
/** The launch screen follows the system theme: PodChat's white canvas or its Dark one. */
const POD_CHAT_SPLASH_BACKGROUND = '#FFFFFF'
const POD_CHAT_SPLASH_DARK_BACKGROUND = '#0B0B0C'

// iOS Info.plist purpose strings and the Expo plugins' permission options.
const PERMISSION_TEXT_KEY = /(UsageDescription|Permission)$/

function podChatEnabled(env) {
  return env.EXPO_PUBLIC_ORCA_POD_CHAT === '1'
}

function podChatPermissionText(text) {
  return text.replace(/\bOrca\b/g, POD_CHAT_NAME)
}

/** A copy of `options` whose permission strings name PodChat; other keys untouched. */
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
  return {
    ...config,
    name: POD_CHAT_NAME,
    scheme: 'podchat',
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
    plugins
  }
}

module.exports = { POD_CHAT_APP_ID, podChatEnabled, podChatPermissionText, withPodChatAppConfig }
