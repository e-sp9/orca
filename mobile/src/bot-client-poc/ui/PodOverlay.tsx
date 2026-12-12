import { useLayoutEffect, useRef, type ComponentProps, type ComponentRef } from 'react'
import { AccessibilityInfo, Platform, View, type GestureResponderEvent } from 'react-native'

export type PodView = ComponentRef<typeof View>
type FocusNode = PodView | HTMLElement | number | null
export type PodFocusTarget = FocusNode | (() => FocusNode)

export function podPressOrigin(event: GestureResponderEvent): PodFocusTarget {
  return event.currentTarget
}

export function podWebElement(target: unknown): HTMLElement | null {
  return typeof HTMLElement !== 'undefined' && target instanceof HTMLElement ? target : null
}

/** Moves the keyboard's and the screen reader's focus to `origin`, where it is still on screen. */
export function podFocus(origin: PodFocusTarget): void {
  const target = typeof origin === 'function' ? origin() : origin
  if (!target) {
    return
  }
  if (Platform.OS === 'web') {
    const element = podWebElement(target)
    if (element?.isConnected && !element.closest('[inert]')) {
      element.focus({ preventScroll: true })
    }
    return
  }
  if (typeof target === 'number') {
    AccessibilityInfo.setAccessibilityFocus(target)
  } else if ('isConnected' in target && target.isConnected === false) {
    // Its screen is gone (a chat switch unmounted the pane it was on): nothing to go back to.
    return
  } else if ('measure' in target) {
    target.focus()
    AccessibilityInfo.sendAccessibilityEvent(target, 'focus')
  }
}

let focusRequest = 0

export function usePodOverlayFocus(
  getFirst: () => PodFocusTarget,
  origin: PodFocusTarget,
  active = true
): void {
  const first = useRef(getFirst)
  useLayoutEffect(() => {
    first.current = getFirst
  }, [getFirst])
  useLayoutEffect(() => {
    if (!active) {
      return
    }
    const request = ++focusRequest
    const frame = requestAnimationFrame(() => {
      if (request === focusRequest) {
        podFocus(first.current())
      }
    })
    return () => {
      cancelAnimationFrame(frame)
      const restore = ++focusRequest
      requestAnimationFrame(() => {
        if (
          restore === focusRequest &&
          (Platform.OS !== 'web' || document.activeElement === document.body)
        ) {
          podFocus(origin)
        }
      })
    }
  }, [active, origin])
}

export function PodOverlayBackground({
  covered,
  ...props
}: ComponentProps<typeof View> & { covered: boolean }) {
  const ref = useRef<PodView>(null)
  useLayoutEffect(() => {
    if (Platform.OS === 'web') {
      podWebElement(ref.current)?.toggleAttribute('inert', covered)
    }
  }, [covered])
  return (
    <View
      {...props}
      ref={ref}
      pointerEvents={covered ? 'none' : 'auto'}
      accessibilityElementsHidden={covered}
      importantForAccessibility={covered ? 'no-hide-descendants' : 'auto'}
    />
  )
}
