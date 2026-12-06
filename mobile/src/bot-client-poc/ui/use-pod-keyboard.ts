// The soft keyboard's height. Expo's Android build draws edge to edge, so the window keeps its size
// when the keyboard opens and KeyboardAvoidingView has nothing to shrink: the composer lifts itself
// by this height instead. The events come from the official keyboard module
// (src/platform/keyboard/keyboard-occlusion): iOS `will` events plus frame changes (a new keyboard,
// the QuickType bar), Android `did` events, and the visual viewport on the web. A chat opened under
// an open keyboard starts from the keyboard's current height rather than zero.
import { useEffect, useState } from 'react'
import {
  currentSoftKeyboardHeight,
  subscribeSoftKeyboard
} from '../../platform/keyboard/keyboard-occlusion'

export function usePodKeyboardHeight(): number {
  const [height, setHeight] = useState(() => Math.max(0, currentSoftKeyboardHeight()))
  useEffect(
    () =>
      subscribeSoftKeyboard(
        (next) => setHeight(Math.max(0, next)),
        () => setHeight(0)
      ),
    []
  )
  return height
}
