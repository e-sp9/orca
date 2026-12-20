import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'

const withSpeech = createRequire(import.meta.url)('./with-sabo-speech.cjs')

it('puts the speech page in the assets and keeps one player package across repeated prebuilds', async () => {
  expect(() => withSpeech({ android: { package: 'dev.orca.app' } })).toThrow('Sabo application ID')
  const config = withSpeech(withSpeech({ android: { package: 'dev.esp9.podchat' } }))
  const dir = mkdtempSync(join(tmpdir(), 'sabo-speech-prebuild-'))
  try {
    const main = {
      language: 'kt',
      path: join(dir, 'MainApplication.kt'),
      contents: 'PackageList(this).packages.apply {\n}'
    }
    await config.mods.android.mainApplication({ modRequest: {}, modResults: main })
    expect(main.contents.match(/add\(SaboSpeechPackage\(\)\)/g)).toHaveLength(1)
    expect(existsSync(join(dir, 'SaboSpeechPlayer.kt'))).toBe(true)
    await config.mods.android.dangerous({ modRequest: { platformProjectRoot: dir } })
    const html = readFileSync(join(dir, 'app/src/main/assets/sabo-speech/engine.html'), 'utf8')
    expect(html).toContain("script-src 'unsafe-inline' 'wasm-unsafe-eval'")
    expect(html).toContain('connect-src https://huggingface.co https://*.hf.co;')
    expect(html.split('"__POD_SPEECH_GENERATION__"')).toHaveLength(2)
    expect(html).not.toMatch(/<\/script>(?!<script>|<\/body>)/)
    expect(readFileSync(join(dir, 'app/src/main/assets/sabo-speech/NOTICE.txt'), 'utf8')).toContain(
      'Apache License'
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
