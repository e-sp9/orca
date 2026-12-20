// Builds Sabo's speech page for the Android app: the page script, the worker's code and chibi-runtime's
// WebAssembly (SIMD build) in one HTML file, which the app reads from its assets into a hidden
// WebView. Run by the Sabo config plugin at prebuild, so only a Sabo build carries it.
const { mkdirSync, readFileSync, realpathSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')

const here = __dirname
const mobile = join(here, '..', '..', '..', '..')
/** The page's own origin: https, so the page is a secure context with Cache Storage. */
const POD_SPEECH_ORIGIN = 'https://sabo-speech.invalid'
const POD_SPEECH_GENERATION = '__POD_SPEECH_GENERATION__'
// The model files come from Hugging Face, which redirects to its CDN (us.aws.cdn.hf.co and the
// like); nothing else is reachable from the page.
const CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline' 'wasm-unsafe-eval'",
  'worker-src blob:',
  'connect-src https://huggingface.co https://*.hf.co',
  "base-uri 'none'",
  "form-action 'none'"
].join('; ')

function bundle(entry) {
  const esbuild = require(join(mobile, 'node_modules', 'esbuild'))
  const result = esbuild.buildSync({
    entryPoints: [join(here, entry)],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: 'chrome97',
    minify: true,
    write: false,
    logLevel: 'error',
    legalComments: 'none',
    // chibi-runtime's own loaders name their .wasm by URL; the worker is handed the bytes instead.
    define: { 'import.meta.url': JSON.stringify(`${POD_SPEECH_ORIGIN}/worker.js`) }
  })
  return result.outputFiles[0].text
}

function chibiFile(...parts) {
  return readFileSync(join(realpathSync(join(mobile, 'node_modules', 'chibi-runtime')), ...parts))
}

/** The page as one HTML string; the app puts its WebView's generation where the marker is. */
function podSpeechEngineHtml() {
  const boot = JSON.stringify({
    generation: POD_SPEECH_GENERATION,
    worker: bundle('pod-speech-worker.ts'),
    tts: chibiFile('dist', 'tts', 'web', 'simd', 'chibi_tts_bg.wasm').toString('base64'),
    yomi: chibiFile('dist', 'yomi', 'web', 'simd', 'chibi_yomi_bg.wasm').toString('base64')
  }).replace(/</g, '\\u003c')
  const page = bundle('pod-speech-page.ts').replace(/<\/script/gi, '<\\/script')
  return [
    '<!doctype html><html><head><meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="${CSP}">`,
    `</head><body><script>window.__podSpeechBoot=${boot};</script>`,
    `<script>${page}</script></body></html>`
  ].join('')
}

/** Writes the page and chibi-runtime's licence into `folder` (the app's assets). */
function writePodSpeechEngine(folder) {
  mkdirSync(folder, { recursive: true })
  const html = podSpeechEngineHtml()
  writeFileSync(join(folder, 'engine.html'), html)
  writeFileSync(
    join(folder, 'NOTICE.txt'),
    [
      'Sabo reads replies aloud with chibi-runtime 0.2.0 (https://github.com/simulacra-inc/chibi-runtime),',
      'and downloads the chibi-tts and chibi-yomi models from Hugging Face (simulacra-inc), all under',
      'the Apache License 2.0, reproduced below.',
      '',
      chibiFile('LICENSE').toString('utf8')
    ].join('\n')
  )
  return Buffer.byteLength(html)
}

module.exports = {
  POD_SPEECH_GENERATION,
  POD_SPEECH_ORIGIN,
  podSpeechEngineHtml,
  writePodSpeechEngine
}
