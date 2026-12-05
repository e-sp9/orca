// PodChat installs next to the official Orca app, so an EXPO_PUBLIC_ORCA_POD_CHAT=1 build takes its own
// name, application id and URL scheme. It also drops the Firebase config: the official
// google-services.json names only dev.orca.app (Gradle refuses any other package), and PodChat leaves
// push to the official app for now, so it never registers a push token. Without the flag the official
// config passes through untouched.
const POD_CHAT_APP_ID = 'dev.esp9.podchat'

function podChatEnabled(env) {
  return env.EXPO_PUBLIC_ORCA_POD_CHAT === '1'
}

function withPodChatAppConfig(config, env = process.env) {
  if (!podChatEnabled(env)) {
    return config
  }
  const android = { ...config.android, package: POD_CHAT_APP_ID }
  delete android.googleServicesFile
  const ios = { ...config.ios, bundleIdentifier: POD_CHAT_APP_ID }
  delete ios.googleServicesFile
  return { ...config, name: 'PodChat', scheme: 'podchat', android, ios }
}

module.exports = { POD_CHAT_APP_ID, podChatEnabled, withPodChatAppConfig }
