// @vitest-environment happy-dom

import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { Text } from 'react-native'
import { afterEach, expect, it, vi } from 'vitest'
import { PodPairingWelcome } from './PodPairingWelcome'

vi.mock('react-native', async () => vi.importActual('react-native-web'))
vi.mock('react-native-svg', () => import('../web-preview/react-native-svg-preview-shim'))

let tree: ReactTestRenderer | undefined
afterEach(() => {
  act(() => tree?.unmount())
  tree = undefined
})

it('greets a first run with the app’s name, Sabo, as the screen’s heading', () => {
  act(() => {
    tree = create(<PodPairingWelcome onScan={() => {}} onPaste={() => {}} topInset={0} />)
  })
  const headings = tree?.root.findAll(
    (node) => node.type === Text && node.props.accessibilityRole === 'header'
  )
  expect(headings?.map((node) => node.props.children)).toEqual(['Sabo'])
})
