import type { KeyboardEvent } from 'react'

export function podTabSpace(pick: () => void) {
  return {
    onKeyDownCapture: (event: KeyboardEvent) => {
      if (
        event.key !== ' ' ||
        event.target !== event.currentTarget ||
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
      event.stopPropagation()
      pick()
    }
  }
}
