const { copyFileSync } = require('node:fs')
const { dirname, join } = require('node:path')
const { AndroidConfig, withAndroidManifest, withMainApplication } = require('expo/config-plugins')
const { POD_CHAT_APP_ID } = require('./pod-chat-app-config.cjs')

const service = '.SaboKeepAliveService'

module.exports = function withSaboKeepAlive(config) {
  if (config.android?.package !== POD_CHAT_APP_ID) {
    throw new Error('The connection service requires the Sabo application ID')
  }
  config = AndroidConfig.Permissions.withPermissions(config, [
    'android.permission.FOREGROUND_SERVICE',
    'android.permission.FOREGROUND_SERVICE_SPECIAL_USE'
  ])
  config = withAndroidManifest(config, (mod) => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(mod.modResults)
    app.service ??= []
    if (!app.service.some((entry) => entry.$['android:name'] === service)) {
      app.service.push({
        $: {
          'android:name': service,
          'android:exported': 'false',
          'android:foregroundServiceType': 'specialUse'
        },
        property: [
          {
            $: {
              'android:name': 'android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE',
              'android:value':
                'User-enabled direct connection to a paired desktop for local reply and question notifications'
            }
          }
        ]
      })
    }
    return mod
  })
  return withMainApplication(config, (mod) => {
    const main = mod.modResults
    const anchor = 'PackageList(this).packages.apply {'
    if (main.language !== 'kt' || !main.contents.includes(anchor)) {
      throw new Error('Cannot locate the Android package list for Sabo')
    }
    if (!main.contents.includes('add(SaboKeepAlivePackage())')) {
      main.contents = main.contents.replace(
        anchor,
        anchor + '\n          add(SaboKeepAlivePackage())'
      )
    }
    const source = 'SaboKeepAliveService.kt'
    copyFileSync(join(__dirname, source), join(dirname(main.path), source))
    return mod
  })
}
