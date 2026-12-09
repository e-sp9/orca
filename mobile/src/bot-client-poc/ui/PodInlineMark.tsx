// A small mark that sits inside a line of text, before the words it belongs to (a link's icon).
// React Native lays a sized view out in the text's flow; the web preview has its own twin.
import type { ReactNode } from 'react'
import { View } from 'react-native'

export function PodInlineMark({
  size,
  gap,
  children
}: {
  size: number
  /** Room between the mark and the words after it. */
  gap: number
  children: ReactNode
}) {
  // An inline view sits on the text's baseline; a small drop centres it on the letters.
  return (
    <View style={{ width: size + gap, height: size, transform: [{ translateY: 2 }] }}>
      {children}
    </View>
  )
}
