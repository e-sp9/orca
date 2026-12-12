import { createElement, useState } from 'react'
export type PodViewerProps = {
  uri: string
  name: string
  onLoad?: () => void
  onError?: () => void
}

export function PodImageViewer({ uri, name, onLoad, onError }: PodViewerProps) {
  const [zoom, setZoom] = useState(false)
  const toggle = () => setZoom((value) => !value)
  return createElement(
    'div',
    { style: { flex: 1, overflow: 'auto', minHeight: 0 } },
    createElement('img', {
      src: uri,
      alt: name,
      onLoad,
      onError,
      tabIndex: 0,
      role: 'button',
      'aria-label': zoom ? '元のサイズに戻す' : 'さらに拡大',
      onClick: toggle,
      onKeyDown: (event: React.KeyboardEvent) => {
        if (event.key === 'Enter' || event.key === ' ') {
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
