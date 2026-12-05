// Mounts PodChat on the in-memory host. Query: ?view=list|chat|welcome &theme=dark &bot=<id>.
import { useMemo } from 'react'
import { AppRegistry } from 'react-native'
import { createMockPodChat } from '../adapters/mock-pod-chat'
import type { PodImageDraft } from '../core/pod-chat-model'
import { PodChatApp } from '../ui/PodChatApp'

const params = new URLSearchParams(window.location.search)
const view = params.get('view')

let shots = 0

/** Stands in for the photo picker: draws a small fake screenshot. */
async function pickDemoScreenshot(): Promise<PodImageDraft[]> {
  const canvas = document.createElement('canvas')
  canvas.width = 320
  canvas.height = 200
  const context = canvas.getContext('2d')
  if (context) {
    context.fillStyle = '#18181b'
    context.fillRect(0, 0, 320, 200)
    context.fillStyle = '#27272a'
    context.fillRect(16, 16, 288, 28)
    context.fillStyle = '#ef4444'
    context.fillRect(16, 84, 288, 48)
    context.fillStyle = '#fca5a5'
    context.font = '12px monospace'
    context.fillText('403 validation_error', 28, 112)
  }
  const dataUri = canvas.toDataURL('image/png')
  shots += 1
  return [
    {
      id: `demo-shot-${shots}`,
      name: `screenshot-${shots}.png`,
      base64: dataUri.slice(dataUri.indexOf(',') + 1),
      previewUri: dataUri
    }
  ]
}

function Preview() {
  const facade = useMemo(() => (view === 'welcome' ? null : createMockPodChat()), [])
  return (
    <PodChatApp
      facade={facade}
      onPairScan={() => console.info('[pod-preview] pair-scan')}
      onPairPaste={() => console.info('[pod-preview] pair-paste')}
      pickImages={pickDemoScreenshot}
      initialThemeMode={params.get('theme') === 'dark' ? 'dark' : 'light'}
      initialBotId={params.get('bot') ?? undefined}
      initialView={view === 'chat' ? 'chat' : 'list'}
      initialPinnedIds={['release', 'design', 'research']}
    />
  )
}

AppRegistry.registerComponent('PodChatPreview', () => Preview)
AppRegistry.runApplication('PodChatPreview', {
  // @ts-expect-error -- react-native-web mounts into a DOM node; the native typings want a number.
  rootTag: document.getElementById('root')
})
