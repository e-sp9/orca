// Preview-only stand-in for react-native-svg: PodChat draws with four elements, which the browser
// has natively. The app bundles the real library through Metro; only this Vite preview uses the shim.
import { createElement, type ReactNode } from 'react'

type SvgElementProps = Record<string, unknown> & { children?: ReactNode }

function element(tag: string) {
  return function PreviewSvgElement({ children, ...props }: SvgElementProps) {
    return createElement(tag, props, children)
  }
}

export function Svg({ children, width, height, viewBox }: SvgElementProps) {
  return createElement(
    'svg',
    { width, height, viewBox, xmlns: 'http://www.w3.org/2000/svg', style: { display: 'block' } },
    children
  )
}

export const Circle = element('circle')
export const Path = element('path')
export const Rect = element('rect')

export default Svg
