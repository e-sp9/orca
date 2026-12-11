// A row moved by its grip (the ≡ at its left, 48dp square): the grip drags at once, with no hold,
// and the sheet under it never scrolls instead. The row follows the finger up and down in its own
// place, raised on a soft shadow, while the rows around it slide over. The rest of the row keeps
// its own buttons, which stay the way to reorder for a screen reader.
import type { ReactNode } from 'react'
import { useLayoutEffect, useRef } from 'react'
import { Animated, StyleSheet, View } from 'react-native'
import { POD_DND_LIFT_SCALE } from '../core/pod-dnd'
import type { PodView } from './PodOverlay'
import { GripIcon } from './PodOrganizeIcons'
import { POD_NATIVE_DRIVER } from './pod-dnd-measure'
import { POD_MIN_TAP_TARGET, usePodTheme } from './pod-theme'
import { usePodDragSensor, type PodDragSensorConfig } from './use-pod-drag-sensor'

export function PodSortHandleRow(props: {
  measureRef: (node: PodView | null) => void
  slide?: Animated.ValueXY
  active: boolean
  sensor: PodDragSensorConfig
  testID?: string
  handleTestID?: string
  children: ReactNode
}) {
  const theme = usePodTheme()
  const scale = useRef(new Animated.Value(1)).current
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
  const { pressed, responder, guardRef, guardStyle } = usePodDragSensor({
    ...sensor,
    handle: true,
    onDragStart: (point, kind) => {
      rise(POD_DND_LIFT_SCALE - 0.02)
      sensor.onDragStart?.(point, kind)
    },
    onDrop: (point) => {
      rise(1)
      sensor.onDrop?.(point)
    },
    onDragCancel: () => {
      scale.setValue(1)
      sensor.onDragCancel?.()
    }
  })
  return (
    <Animated.View
      ref={props.measureRef}
      testID={props.testID}
      style={[
        props.slide ? { transform: props.slide.getTranslateTransform() } : null,
        props.active && styles.raised
      ]}
    >
      <Animated.View
        style={[
          styles.row,
          { transform: [{ scale }] },
          props.active && {
            backgroundColor: theme.floating,
            boxShadow:
              theme.mode === 'dark'
                ? '0px 10px 24px rgba(0,0,0,0.45)'
                : '0px 10px 24px rgba(0,0,0,0.14), 0px 2px 6px rgba(0,0,0,0.06)'
          }
        ]}
      >
        <View
          ref={guardRef}
          testID={props.handleTestID}
          {...responder}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[
            styles.handle,
            guardStyle,
            (pressed || props.active) && { backgroundColor: theme.surfaceHover }
          ]}
        >
          <GripIcon color={props.active ? theme.ink : theme.ink3} size={20} />
        </View>
        {props.children}
      </Animated.View>
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  raised: { zIndex: 20 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    minHeight: 54,
    paddingRight: 4,
    borderRadius: 16
  },
  handle: {
    width: POD_MIN_TAP_TARGET,
    height: POD_MIN_TAP_TARGET,
    borderRadius: POD_MIN_TAP_TARGET / 2,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  }
})
