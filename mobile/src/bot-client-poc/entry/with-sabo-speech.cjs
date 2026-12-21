const { copyFileSync } = require('node:fs')
const { dirname, join } = require('node:path')
const { withDangerousMod, withMainApplication } = require('expo/config-plugins')
const { POD_CHAT_APP_ID } = require('./pod-chat-app-config.cjs')
const { writePodSpeechEngine } = require('../speech/engine/build-pod-speech-engine.cjs')

// Reading replies aloud: the speech page (chibi-runtime's worker and WebAssembly) in the app's
// assets, and the audio player that plays what it synthesizes.
module.exports = function withSaboSpeech(config) {
  if (config.android?.package !== POD_CHAT_APP_ID) {
    throw new Error('Reading aloud requires the Sabo application ID')
  }
  config = withDangerousMod(config, [
    'android',
    (mod) => {
      const assets = join(mod.modRequest.platformProjectRoot, 'app', 'src', 'main', 'assets')
      writePodSpeechEngine(join(assets, 'sabo-speech'))
      return mod
    }
  ])
  return withMainApplication(config, (mod) => {
    const main = mod.modResults
    const anchor = 'PackageList(this).packages.apply {'
    if (main.language !== 'kt' || !main.contents.includes(anchor)) {
      throw new Error('Cannot locate the Android package list for Sabo')
    }
    if (!main.contents.includes('add(SaboSpeechPackage())')) {
      main.contents = main.contents.replace(anchor, anchor + '\n          add(SaboSpeechPackage())')
    }
    const source = 'SaboSpeechPlayer.kt'
    copyFileSync(join(__dirname, source), join(dirname(main.path), source))
    return mod
  })
}
