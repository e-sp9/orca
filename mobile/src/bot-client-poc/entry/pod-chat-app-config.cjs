// PodChat installs next to the official Orca app, so an EXPO_PUBLIC_ORCA_POD_CHAT=1 build takes its own
// name, application id and URL scheme. It also drops the Firebase config: the official
// google-services.json names only dev.orca.app (Gradle refuses any other package), and PodChat leaves
// push to the official app for now, so it never registers a push token. The OS permission prompts
// ("Allow Orca to …") name PodChat instead; every other word and setting stays the official one.
// Without the flag the official config passes through untouched.
const POD_CHAT_APP_ID = 'dev.esp9.podchat'
const POD_CHAT_NAME = 'PodChat'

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

function withPodChatAppConfig(config, env = process.env) {
  if (!podChatEnabled(env)) {
    return config
  }
  const android = { ...config.android, package: POD_CHAT_APP_ID }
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
    ? config.plugins.map((plugin) =>
        Array.isArray(plugin) && plugin.length === 2
          ? [plugin[0], withPodChatPermissionTexts(plugin[1])]
          : plugin
      )
    : config.plugins
  return { ...config, name: POD_CHAT_NAME, scheme: 'podchat', android, ios, plugins }
}

module.exports = { POD_CHAT_APP_ID, podChatEnabled, podChatPermissionText, withPodChatAppConfig }
