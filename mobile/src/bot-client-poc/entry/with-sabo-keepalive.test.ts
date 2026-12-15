import { mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'

const withKeepAlive = createRequire(import.meta.url)('./with-sabo-keepalive.cjs')

it('keeps one private special-use service and one package across repeated prebuilds', async () => {
  const config = withKeepAlive(withKeepAlive({ android: { package: 'dev.esp9.podchat' } }))
  const mods = config.mods.android
  const app = { $: { 'android:name': '.MainApplication' }, service: [] }
  await mods.manifest({ modRequest: {}, modResults: { manifest: { application: [app] } } })
  expect(app.service).toEqual([
    {
      $: {
        'android:name': '.SaboKeepAliveService',
        'android:exported': 'false',
        'android:foregroundServiceType': 'specialUse'
      },
      property: [
        {
          $: {
            'android:name': 'android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE',
            'android:value': expect.stringContaining('direct connection')
          }
        }
      ]
    }
  ])
  const dir = mkdtempSync(join(tmpdir(), 'sabo-prebuild-'))
  try {
    const main = {
      language: 'kt',
      path: join(dir, 'MainApplication.kt'),
      contents: 'PackageList(this).packages.apply {\n}'
    }
    await mods.mainApplication({ modRequest: {}, modResults: main })
    expect(main.contents.match(/add\(SaboKeepAlivePackage\(\)\)/g)).toHaveLength(1)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
