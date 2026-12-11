// One draggable item in place: it takes its presses through usePodDragSensor, rises a little under
// a held finger (so the person sees it is caught before anything moves), slides aside when another
// item needs its slot, and while it is the one being dragged stays behind as a faded ghost or an
// empty seat. Its children get whether it is pressed, for the row's pressed fill.
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Animated, StyleSheet, type StyleProp, type ViewStyle } from 'react-native'
import { POD_DND_LIFT_SCALE } from '../core/pod-dnd'
import type { PodView } from './PodOverlay'
import { POD_NATIVE_DRIVER } from './pod-dnd-measure'
import { usePodTheme } from './pod-theme'
import { usePodDragSensor, type PodDragSensorConfig } from './use-pod-drag-sensor'

/** How the item being dragged looks in its own place. */
export type PodDragGhost = 'faded' | 'seat' | 'hidden' | null

export function PodDragItem(props: {
  sensor: PodDragSensorConfig
  /** The view a board measures: the item at its own size, without its slide or lift. */
  measureRef?: (node: PodView | null) => void
  slide?: Animated.ValueXY
  ghost?: PodDragGhost
  /** The item's outer box (a stage column's width). */
  style?: StyleProp<ViewStyle>
  /** The lifted item's corners, so its shadow follows its shape. */
  radius: number
  /** The item itself follows the finger (along its line), raised, instead of a floating copy. */
  inPlace?: boolean
  /** It is the item being dragged (kept above the others until it has landed). */
  active?: boolean
  testID?: string
  children: (pressed: boolean) => ReactNode
}) {
  const theme = usePodTheme()
  const scale = useRef(new Animated.Value(1)).current
  const [lifted, setLifted] = useState(false)
  useLayoutEffect(() => () => scale.stopAnimation(), [scale])
  const rise = (to: number) =>
    Animated.spring(scale, {
      toValue: to,
      stiffness: 420,
      damping: 30,
      mass: 0.8,
      useNativeDriver: POD_NATIVE_DRIVER
    }).start()
  const { sensor } = props
  const settle = () => {
    if (props.inPlace) {
      setLifted(false)
      rise(1)
    }
  }
  const { pressed, responder, guardRef, guardStyle } = usePodDragSensor({
    ...sensor,
    onLift: (point, kind) => {
      setLifted(true)
      rise(POD_DND_LIFT_SCALE)
      sensor.onLift?.(point, kind)
    },
    onUnlift: () => {
      setLifted(false)
      rise(1)
      sensor.onUnlift?.()
    },
    onDragStart: (point, kind) => {
      if (props.inPlace) {
        setLifted(true)
        rise(POD_DND_LIFT_SCALE)
      } else {
        // The floating copy takes over from here; the item itself stays behind, at rest.
        setLifted(false)
        scale.setValue(1)
      }
      sensor.onDragStart?.(point, kind)
    },
    onDrop: (point) => {
      settle()
      sensor.onDrop?.(point)
    },
    onDragCancel: () => {
      setLifted(false)
      scale.setValue(1)
      sensor.onDragCancel?.()
    }
  })
  const measureRef = props.measureRef
  const ref = useMemo(
    () => (node: PodView | null) => {
      measureRef?.(node)
      guardRef(node)
    },
    [measureRef, guardRef]
  )
  const ghost = props.ghost ?? null
  const liftStyle = lifted
    ? {
        borderRadius: props.radius,
        backgroundColor: theme.floating,
        boxShadow:
          theme.mode === 'dark'
            ? '0px 10px 24px rgba(0,0,0,0.45)'
            : '0px 12px 28px rgba(0,0,0,0.16), 0px 2px 6px rgba(0,0,0,0.08)'
      }
    : null
  return (
    <Animated.View
      testID={props.testID}
      style={[
        props.style,
        props.slide ? { transform: props.slide.getTranslateTransform() } : null,
        lifted || props.active ? styles.raised : null
      ]}
    >
      <Animated.View ref={ref} {...responder} style={guardStyle}>
        <Animated.View style={[{ transform: [{ scale }] }, liftStyle]}>
          <Animated.View
            style={ghost === 'faded' ? styles.faded : ghost ? styles.gone : null}
            importantForAccessibility={ghost ? 'no-hide-descendants' : 'auto'}
          >
            {props.children(pressed)}
          </Animated.View>
          {ghost === 'seat' ? (
            // Drawn over the item, never as a border of its own box: a border would narrow the
            // label inside and could wrap it onto another line, changing the stage's height.
            <Animated.View
              pointerEvents="none"
              style={[
                StyleSheet.absoluteFill,
                styles.seat,
                {
                  borderRadius: props.radius,
                  borderColor: theme.ink3,
                  backgroundColor: theme.surfaceSoft
                }
              ]}
            />
          ) : null}
        </Animated.View>
      </Animated.View>
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  raised: { zIndex: 20 },
  faded: { opacity: 0.32 },
  gone: { opacity: 0 },
  seat: { borderWidth: 1.5, borderStyle: 'dashed', opacity: 0.6 }
})
