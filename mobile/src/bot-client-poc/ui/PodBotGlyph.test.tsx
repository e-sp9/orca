// @vitest-environment happy-dom

import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { Image, View } from 'react-native'
import { afterEach, expect, it, vi } from 'vitest'
import { POD_PICTURE_PLATE_LIGHT } from '../core/pod-avatar-look'
import type { PodGlyph } from '../core/pod-chat-model'
import { PodBotGlyph } from './PodBotGlyph'

vi.mock('react-native', async () => vi.importActual('react-native-web'))
vi.mock('react-native-svg', () => import('../web-preview/react-native-svg-preview-shim'))

let tree: ReactTestRenderer | undefined
afterEach(() => {
  act(() => tree?.unmount())
  tree = undefined
})

function render(glyph: PodGlyph, canvas: string) {
  act(() => {
    tree = create(<PodBotGlyph glyph={glyph} size={44} ringColor={canvas} />)
  })
  const root = tree?.root
  const frame = root
    ?.findAllByProps({ testID: 'pod-glyph-picture' })
    .find((each) => each.type === View)
  const plate: unknown = frame?.props.style?.backgroundColor ?? null
  return { root, frame, plate }
}

const white: PodGlyph = {
  shape: 'capsule',
  color: '#FFFFFF',
  picture: { uri: 'data:image/png;base64,AAAA', tone: 'light', opaque: false }
}

it('draws a white desktop picture on a soft plate in Light, and bare in Dark', () => {
  expect(render(white, '#FFFFFF').plate).toBe(POD_PICTURE_PLATE_LIGHT)
  expect(render(white, '#141414').plate).toBeNull()
})

it('draws a coloured picture bare, the picture itself contained in its square', () => {
  const { root, plate } = render(
    { ...white, picture: { uri: 'data:image/png;base64,BBBB', tone: 'mid', opaque: false } },
    '#FFFFFF'
  )
  expect(plate).toBeNull()
  expect(root?.findByType(Image).props).toMatchObject({
    resizeMode: 'contain',
    source: { uri: 'data:image/png;base64,BBBB' }
  })
})

it('draws the shape, with no picture, when the desktop set none', () => {
  const { root, frame } = render({ shape: 'orbit', color: '#7C5CFC' }, '#FFFFFF')
  expect(frame).toBeUndefined()
  expect(root?.findAllByType(Image)).toHaveLength(0)
})
