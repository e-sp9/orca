// Metro removes reading aloud's controls from official native bundles.
type Controls = typeof import('./PodSpeechControls')

const controls: Controls =
  process.env.EXPO_PUBLIC_ORCA_POD_CHAT === '1'
    ? require('./PodSpeechControls.tsx')
    : { PodSpeechToggle: () => null, PodSpeechBar: () => null, PodSpeechReplyButton: () => null }

export const { PodSpeechToggle, PodSpeechBar, PodSpeechReplyButton } = controls
