// One way out of whatever is drawn over the chat: Android's back button, and Esc in the web
// preview. Each layer on screen registers itself; a press closes only the topmost one (a menu over
// a sheet over the profile over the chat), so nothing closes behind what the person is looking at.
import { useEffect, useRef } from 'react'
import { BackHandler, Platform } from 'react-native'

/** Higher levels sit on top; two layers of one level close newest first. */
export const POD_LAYER = { screen: 0, search: 1, profile: 2, sheet: 3, popover: 4 } as const
export type PodLayerLevel = (typeof POD_LAYER)[keyof typeof POD_LAYER]

type Layer = { level: number; dismiss: { current: (() => void) | null } }

const layers: Layer[] = []
let stopListening: (() => void) | null = null

/** The layer a press closes: the highest level, the newest within it. */
export function podTopLayer<T extends { level: number }>(all: readonly T[]): T | null {
  let top: T | null = null
  for (const layer of all) {
    if (top === null || layer.level >= top.level) {
      top = layer
    }
  }
  return top
}

function dismissTop(): boolean {
  const top = podTopLayer(layers)
  if (!top) {
    return false
  }
  top.dismiss.current?.()
  return true
}

function listen(): () => void {
  // react-native-web has no back button (its BackHandler only logs an error): Esc stands in.
  if (Platform.OS !== 'web') {
    const back = BackHandler.addEventListener('hardwareBackPress', dismissTop)
    return () => back.remove()
  }
  if (typeof document === 'undefined') {
    return () => {}
  }
  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && dismissTop()) {
      event.preventDefault()
    }
  }
  document.addEventListener('keydown', onKey)
  return () => document.removeEventListener('keydown', onKey)
}

/** Registers a layer while `onDismiss` is set; null (nothing to close) registers nothing. */
export function usePodDismiss(onDismiss: (() => void) | null, level: PodLayerLevel): void {
  const dismiss = useRef(onDismiss)
  useEffect(() => {
    dismiss.current = onDismiss
  }, [onDismiss])
  const active = onDismiss !== null
  useEffect(() => {
    if (!active) {
      return
    }
    const layer: Layer = { level, dismiss }
    layers.push(layer)
    stopListening ??= listen()
    return () => {
      layers.splice(layers.indexOf(layer), 1)
      if (layers.length === 0) {
        stopListening?.()
        stopListening = null
      }
    }
  }, [active, level])
}
