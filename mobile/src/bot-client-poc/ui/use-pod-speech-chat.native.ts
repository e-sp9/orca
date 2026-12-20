// Metro removes reading aloud's chat hooks from official native bundles.
type Hooks = typeof import('./use-pod-speech-chat')

const STOP_NOTHING = () => {}

const hooks: Hooks =
  process.env.EXPO_PUBLIC_ORCA_POD_CHAT === '1'
    ? require('./use-pod-speech-chat.ts')
    : { usePodSpeechChat: () => {}, usePodSpeechInterrupt: () => STOP_NOTHING }

export const { usePodSpeechChat, usePodSpeechInterrupt } = hooks
