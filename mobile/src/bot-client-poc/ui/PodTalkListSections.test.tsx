// @vitest-environment happy-dom

import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import type { PodBot } from '../core/pod-chat-model'
import { PodTalkListSections } from './PodTalkListSections'

vi.mock('react-native', async () => vi.importActual('react-native-web'))
vi.mock('react-native-svg', () => import('../web-preview/react-native-svg-preview-shim'))

const bot: PodBot = {
  id: 'release',
  name: 'Release Manager',
  homeChatId: null,
  needsYou: 0,
  working: false,
  paused: false,
  preview: null,
  lastActiveAt: null,
  avatarColor: null,
  workspaceId: null,
  createdAt: null
}

function TalkList() {
  const [collapsed, setCollapsed] = useState(false)
  return (
    <PodTalkListSections
      sections={[{ id: 'work', name: '仕事', bots: [bot], collapsed, mark: null }]}
      unread={new Set()}
      wide={false}
      canvas="white"
      selectedBotId={null}
      now={0}
      glyphOf={() => ({ shape: 'orbit', color: '#000000' })}
      onSelectBot={() => {}}
      onToggleSection={(_, nextCollapsed) => setCollapsed(nextCollapsed)}
      pressOf={() => ({})}
      sensorOf={() => ({ canDrag: false })}
      sectionRef={() => () => {}}
      rowRef={() => () => {}}
      drag={null}
      incoming={null}
    />
  )
}

it('exposes the expansion state of the talk-list section as it opens and closes', () => {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)

  try {
    act(() => root.render(<TalkList />))
    const heading = container.querySelector<HTMLElement>(
      '[role="button"][data-testid="pod-section-work"]'
    )
    if (!heading) {
      throw new Error('Expected the talk-list section button')
    }
    const row = () => container.querySelector('[data-testid="pod-bot-row-release"]')
    expect(row()).not.toBeNull()
    expect.soft(heading.getAttribute('aria-expanded')).toBe('true')

    act(() => heading.click())
    expect(row()).toBeNull()
    expect.soft(heading.getAttribute('aria-expanded')).toBe('false')

    act(() => heading.click())
    expect(row()).not.toBeNull()
    expect(heading.getAttribute('aria-expanded')).toBe('true')
  } finally {
    act(() => root.unmount())
    container.remove()
  }
})
