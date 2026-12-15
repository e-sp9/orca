import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'

const applyHealth = createRequire(import.meta.url)('./with-sabo-health-connect.cjs')
afterEach(() => vi.unstubAllEnvs())

it('removes verification access and sources when switching back to a distribution build', async () => {
  const root = mkdtempSync(join(tmpdir(), 'sabo-health-'))
  const manifest = {
    application: [{ $: { 'android:name': '.MainApplication' } }],
    queries: [{ intent: [] }]
  }
  const main = { language: 'kt', contents: 'PackageList(this).packages.apply {\n}' }
  const build = { contents: 'dependencies { implementation("com.facebook.react:react-android") }' }
  const receiver = join(root, 'app/src/main/java/dev/esp9/podchat/SaboHealthVerifyReceiver.kt')
  const hooks = /WRITE_WEIGHT|WRITE_BODY_FAT|ALLOW_LOOPBACK_HTTP|SaboHealthVerifyReceiver/g
  try {
    for (const verify of [undefined, '1', undefined]) {
      vi.stubEnv('SABO_HEALTH_VERIFY', verify)
      const config = applyHealth(applyHealth({ android: { package: 'dev.esp9.podchat' } }))
      const mods = config.mods.android
      const modRequest = { platformProjectRoot: root }
      await mods.manifest({ modRequest, modResults: { manifest } })
      await mods.dangerous({ modRequest, modResults: {} })
      await mods.mainApplication({ modRequest, modResults: main })
      await mods.appBuildGradle({ modRequest, modResults: build })
      const properties = await mods.gradleProperties({ modRequest, modResults: [] })
      expect(properties.modResults).toEqual([
        { type: 'property', key: 'android.minSdkVersion', value: '26' }
      ])
      const policy = readFileSync(receiver.replace('VerifyReceiver', 'Loopback'), 'utf8')
      expect(policy.includes('ALLOW_LOOPBACK_HTTP')).toBe(!!verify)
      expect(policy.includes('10.0.2.2')).toBe(!!verify)
      const rules = readFileSync(join(root, 'app', 'sabo-health.pro'), 'utf8')
      expect(rules.includes('isRunningOnStockEmulator')).toBe(!verify)
      expect(build.contents.split('sabo-health.pro')).toHaveLength(2)
      const xml = JSON.stringify(manifest)
      expect(xml.match(hooks) ?? []).toHaveLength(verify ? 4 : 0)
      expect(existsSync(receiver)).toBe(!!verify)
      for (const name of [
        'READ_WEIGHT',
        'READ_BODY_FAT',
        'READ_HEALTH_DATA_IN_BACKGROUND',
        'ViewPermissionUsageActivity',
        'com.google.android.apps.healthdata',
        'ACTION_SHOW_PERMISSIONS_RATIONALE',
        'START_VIEW_PERMISSION_USAGE'
      ]) {
        expect(xml.split(name)).toHaveLength(2)
      }
      expect(main.contents.split('SaboHealthPackage')).toHaveLength(2)
      for (const name of [
        'connect-client:1.1.0',
        'work-runtime:2.12.0',
        'kotlinx-coroutines-android:1.10.2',
        'junit:junit:4.13.2'
      ]) {
        expect(build.contents.split(name)).toHaveLength(2)
      }
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
