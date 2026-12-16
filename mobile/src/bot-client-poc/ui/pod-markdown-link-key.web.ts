import type { KeyboardEvent } from 'react'

export function podMarkdownLinkKey(open: (link: HTMLElement) => void) {
  return {
    // Handle Enter before React Native Web's Pressable starts its own key handling.
    onKeyDownCapture: (event: KeyboardEvent<HTMLElement>) => {
      if (event.key !== 'Enter' || event.target !== event.currentTarget) {
        return
      }
      event.stopPropagation()
      if (
        event.nativeEvent.isComposing ||
        event.nativeEvent.keyCode === 229 ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.repeat
      ) {
        return
      }
      event.preventDefault()
      open(event.currentTarget)
    }
  }
}
