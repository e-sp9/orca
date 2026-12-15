import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native'
import type { usePodChatFollow } from './use-pod-chat-follow'

export function podChatScrollEvents(follow: ReturnType<typeof usePodChatFollow>) {
  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent
    const metrics = {
      offsetY: contentOffset.y,
      viewportHeight: layoutMeasurement.height,
      contentHeight: contentSize.height
    }
    follow.onScroll(metrics)
  }
  return {
    ...follow.scrollProps,
    onScroll,
    // A throttled scroll can skip the final position of a drag or glide.
    onScrollEndDrag(event: NativeSyntheticEvent<NativeScrollEvent>) {
      onScroll(event)
      follow.scrollProps.onScrollEndDrag()
    },
    onMomentumScrollEnd(event: NativeSyntheticEvent<NativeScrollEvent>) {
      onScroll(event)
      follow.scrollProps.onMomentumScrollEnd()
    }
  }
}
