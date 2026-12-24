import type { KeyboardEvent } from 'react'
import type { PodPressRole } from './pod-press-keys'

export function podPressKeys(press: (element: HTMLElement) => void, role: PodPressRole) {
  return {
    onKeyDownCapture: (event: KeyboardEvent<HTMLElement>) => {
      const space = event.key === ' '
      const switchEnter = role === 'switch' && event.key === 'Enter'
      if ((!space && !switchEnter) || event.target !== event.currentTarget) {
        return
      }
      const ignored =
        event.currentTarget.getAttribute('aria-disabled') === 'true' ||
        event.nativeEvent.isComposing ||
        event.nativeEvent.keyCode === 229 ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey
      if (switchEnter) {
        // PressResponder handles Enter even during composition or with modifiers.
        if (ignored || event.repeat) {
          event.stopPropagation()
        }
        return
      }
      if (ignored || (event.repeat && (role === 'tab' || role === 'radio'))) {
        return
      }
      event.preventDefault()
      event.stopPropagation()
      if (!event.repeat) {
        press(event.currentTarget)
      }
    }
  }
}
