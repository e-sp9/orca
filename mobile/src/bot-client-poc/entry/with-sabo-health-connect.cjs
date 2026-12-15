const { copyFileSync, mkdirSync, rmSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')
const {
  AndroidConfig,
  withGradleProperties,
  withAndroidManifest,
  withAppBuildGradle,
  withMainApplication,
  withDangerousMod
} = require('expo/config-plugins')
const { POD_CHAT_APP_ID } = require('./pod-chat-app-config.cjs')

// Metro's stock emulator host is unused in standalone Sabo releases.
const releaseRules = `-assumevalues class com.facebook.react.modules.systeminfo.AndroidInfoHelpers {
    private boolean isRunningOnStockEmulator() return false;
}
`

const rationale = '.SaboHealthRationaleActivity'
const receiver = '.SaboHealthVerifyReceiver'
const loopback = 'dev.esp9.podchat.health.ALLOW_LOOPBACK_HTTP'
const writes = [
  'android.permission.health.WRITE_WEIGHT',
  'android.permission.health.WRITE_BODY_FAT'
]

function declare(parent, tag, name, attributes = {}, children = {}) {
  parent[tag] ??= []
  if (!parent[tag].some((entry) => entry.$['android:name'] === name)) {
    parent[tag].push({ $: { 'android:name': name, ...attributes }, ...children })
  }
}

function remove(parent, tag, names) {
  if (parent[tag]) {
    parent[tag] = parent[tag].filter((entry) => !names.includes(entry.$['android:name']))
  }
}

function configureManifest(results, verify) {
  const { manifest } = results
  const app = AndroidConfig.Manifest.getMainApplicationOrThrow(results)
  remove(manifest, 'uses-permission', writes)
  remove(app, 'receiver', [receiver])
  remove(app, 'meta-data', [loopback])
  if (verify) {
    for (const permission of writes) {
      declare(manifest, 'uses-permission', permission)
    }
    declare(app, 'receiver', receiver, {
      'android:exported': 'true',
      'android:permission': 'android.permission.DUMP'
    })
    declare(app, 'meta-data', loopback, { 'android:value': 'true' })
  }
  for (const permission of ['READ_WEIGHT', 'READ_BODY_FAT', 'READ_HEALTH_DATA_IN_BACKGROUND']) {
    declare(manifest, 'uses-permission', `android.permission.health.${permission}`)
  }
  manifest.queries ??= []
  manifest.queries[0] ??= {}
  declare(manifest.queries[0], 'package', 'com.google.android.apps.healthdata')
  const explain = {}
  declare(explain, 'action', 'androidx.health.ACTION_SHOW_PERMISSIONS_RATIONALE')
  declare(
    app,
    'activity',
    rationale,
    { 'android:exported': 'true', 'android:theme': '@style/AppTheme' },
    { 'intent-filter': [explain] }
  )
  const usage = {}
  declare(usage, 'action', 'android.intent.action.VIEW_PERMISSION_USAGE')
  declare(usage, 'category', 'android.intent.category.HEALTH_PERMISSIONS')
  declare(
    app,
    'activity-alias',
    '.ViewPermissionUsageActivity',
    {
      'android:exported': 'true',
      'android:targetActivity': rationale,
      'android:permission': 'android.permission.START_VIEW_PERMISSION_USAGE'
    },
    { 'intent-filter': [usage] }
  )
}

module.exports = function withSaboHealthConnect(config) {
  if (config.android?.package !== POD_CHAT_APP_ID) {
    throw new Error('Health Connect requires the Sabo application ID')
  }
  const verify = process.env.SABO_HEALTH_VERIFY === '1'
  config = withGradleProperties(config, (mod) => {
    mod.modResults = mod.modResults.filter((item) => item.key !== 'android.minSdkVersion')
    mod.modResults.push({ type: 'property', key: 'android.minSdkVersion', value: '26' })
    return mod
  })
  config = withAppBuildGradle(config, (mod) => {
    const build = mod.modResults
    const tests = `android.buildTypes.release.proguardFile("sabo-health.pro")
androidComponents {
    beforeVariants(selector().withBuildType("release")) { variant ->
        variant.enableUnitTest = true
    }
}`
    if (!build.contents.includes(tests)) {
      build.contents += '\n' + tests + '\n'
    }
    const anchor = 'implementation("com.facebook.react:react-android")'
    if (!build.contents.includes(anchor)) {
      throw new Error('Missing React Android dependency')
    }
    for (const line of [
      'implementation("androidx.health.connect:connect-client:1.1.0")',
      'implementation("androidx.work:work-runtime:2.12.0")',
      'implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.10.2")',
      'testImplementation("junit:junit:4.13.2")'
    ]) {
      if (!build.contents.includes(line)) {
        build.contents = build.contents.replace(anchor, anchor + '\n    ' + line)
      }
    }
    return mod
  })
  config = withAndroidManifest(config, (mod) => {
    configureManifest(mod.modResults, verify)
    return mod
  })
  config = withMainApplication(config, (mod) => {
    const main = mod.modResults
    const anchor = 'PackageList(this).packages.apply {'
    if (main.language !== 'kt' || !main.contents.includes(anchor)) {
      throw new Error('Missing Sabo package list')
    }
    if (!main.contents.includes('add(SaboHealthPackage())')) {
      main.contents = main.contents.replace(anchor, anchor + '\n          add(SaboHealthPackage())')
    }
    return mod
  })
  return withDangerousMod(config, [
    'android',
    (mod) => {
      const rules = join(mod.modRequest.platformProjectRoot, 'app', 'sabo-health.pro')
      mkdirSync(join(mod.modRequest.platformProjectRoot, 'app'), { recursive: true })
      writeFileSync(rules, verify ? '' : releaseRules)
      for (const source of ['main', 'test']) {
        const dir = join(
          mod.modRequest.platformProjectRoot,
          'app',
          'src',
          source,
          'java',
          ...POD_CHAT_APP_ID.split('.')
        )
        mkdirSync(dir, { recursive: true })
        const names =
          source === 'main'
            ? ['Plan', 'Store', 'Sync', 'Worker', 'Module', 'RationaleActivity']
            : ['PlanTest']
        if (source === 'main') {
          copyFileSync(
            join(__dirname, verify ? 'SaboHealthVerifyLoopback.kt' : 'SaboHealthLoopback.kt'),
            join(dir, 'SaboHealthLoopback.kt')
          )
          if (verify) {
            names.push('VerifyReceiver')
          } else {
            rmSync(join(dir, 'SaboHealthVerifyReceiver.kt'), { force: true })
          }
        }
        for (const name of names) {
          const file = `SaboHealth${name}.kt`
          copyFileSync(join(__dirname, file), join(dir, file))
        }
      }
      return mod
    }
  ])
}
