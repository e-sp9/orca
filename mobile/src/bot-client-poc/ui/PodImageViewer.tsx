import { createElement, useLayoutEffect, useRef, useState } from 'react'
import { podPressKeys } from './pod-press-keys'

export type PodViewerProps = {
  uri: string
  name: string
  onLoad?: () => void
  onError?: () => void
}

export function PodImageViewer({ uri, name, onLoad, onError }: PodViewerProps) {
  const [zoom, setZoom] = useState(false)
  const viewport = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const view = viewport.current
    if (view) {
      view.scrollLeft = (view.scrollWidth - view.clientWidth) / 2
      view.scrollTop = (view.scrollHeight - view.clientHeight) / 2
    }
  }, [zoom])
  const toggle = () => setZoom((value) => !value)
  return createElement(
    'div',
    { ref: viewport, style: { flex: 1, overflow: 'auto', minHeight: 0 } },
    createElement('img', {
      src: uri,
      alt: name,
      onLoad,
      onError,
      tabIndex: 0,
      role: 'button',
      'aria-label': zoom ? '元のサイズに戻す' : 'さらに拡大',
      onClick: toggle,
      ...podPressKeys(toggle, 'button'),
      onKeyDown: (event: React.KeyboardEvent) => {
        if (event.key === 'Enter') {
          toggle()
        }
      },
      style: {
        objectFit: 'contain',
        width: zoom ? '200%' : '100%',
        height: zoom ? '200%' : '100%',
        display: 'block',
        cursor: zoom ? 'zoom-out' : 'zoom-in'
      }
    })
  )
}
