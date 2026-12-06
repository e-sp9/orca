// The soft keyboard's height. Expo's Android build draws edge to edge, so the window keeps its size
// when the keyboard opens and KeyboardAvoidingView has nothing to shrink: the composer lifts itself
// by this height instead (iOS hears `will` events to move with the keyboard, Android `did`).
import { useEffect, useState } from 'react'
import { Keyboard, Platform } from 'react-native'

export function usePodKeyboardHeight(): number {
  const [height, setHeight] = useState(0)
  useEffect(() => {
    const ios = Platform.OS === 'ios'
    const shown = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (event) =>
      setHeight(Math.max(0, event.endCoordinates.height))
    )
    const hidden = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () =>
      setHeight(0)
    )
    return () => {
      shown.remove()
      hidden.remove()
    }
  }, [])
  return height
}
