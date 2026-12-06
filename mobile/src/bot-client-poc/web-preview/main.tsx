// Mounts PodChat on the in-memory host. Query: ?view=list|chat|welcome|glyphs &theme=dark|system
// &bot=<id> &fail=send (every send is refused after a moment, to show a failed send)
// &threads=many (each bot lists 24 extra chats, to show the chat sheet scrolling).
import { useMemo } from 'react'
import { AppRegistry, ScrollView, Text, View } from 'react-native'
import { createMockPodChat } from '../adapters/mock-pod-chat'
import type { PodChatFacade } from '../core/pod-chat-facade'
import type { PodGlyphShape, PodImageDraft } from '../core/pod-chat-model'
import { PodBotGlyph } from '../ui/PodBotGlyph'
import { PodChatApp } from '../ui/PodChatApp'
import { podTheme, PodThemeContext } from '../ui/pod-theme'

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

/** The demo host, with sends refused after a short wait when the preview asks for it. */
function previewFacade(): PodChatFacade {
  const mock = createMockPodChat()
  const many: Partial<PodChatFacade> =
    params.get('threads') === 'many'
      ? {
          listThreads: async (botId) => [
            ...(await mock.listThreads(botId)),
            ...Array.from({ length: 24 }, (_, index) => ({
              chatId: `${botId}:extra-${index}`,
              itemsChatId: `${botId}:extra-${index}`,
              title: `過去のチャット ${index + 1}`,
              home: false,
              live: 'idle' as const,
              lastActiveAt: Date.now() - (index + 2) * 86_400_000,
              preview: 'プレビュー用の過去の会話',
              closed: false
            }))
          ]
        }
      : {}
  const fail = params.get('fail')
  if (fail !== 'send' && fail !== 'unknown') {
    return { ...mock, ...many }
  }
  return {
    ...mock,
    ...many,
    send: () =>
      new Promise((resolve) =>
        setTimeout(
          () =>
            resolve(
              fail === 'unknown'
                ? { status: 'unknown' }
                : { status: 'rejected', message: 'ホストに接続できないため送れませんでした' }
            ),
          1500
        )
      )
  }
}

const SHAPES: PodGlyphShape[] = [
  'circle',
  'squircle',
  'hex',
  'diamond',
  'clover',
  'arch',
  'tri',
  'drop',
  'pill'
]
const COLORS = [
  '#141414',
  '#F59E0B',
  '#1f7aec',
  '#16a34a',
  '#e11d48',
  '#7c3aed',
  '#c97a2b',
  '#52525b'
]

/** Every glyph shape in a spread of colours, on the canvas of the chosen theme. */
function GlyphGallery({ dark }: { dark: boolean }) {
  const theme = podTheme(dark ? 'dark' : 'light')
  return (
    <PodThemeContext.Provider value={theme}>
      <ScrollView
        style={{ flex: 1, backgroundColor: theme.bg }}
        contentContainerStyle={{ padding: 16, gap: 12 }}
      >
        {SHAPES.map((shape) => (
          <View key={shape} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text style={{ width: 64, color: theme.ink2, fontSize: 12 }}>{shape}</Text>
            {COLORS.map((color) => (
              <PodBotGlyph key={color} glyph={{ shape, color }} size={34} ringColor={theme.bg} />
            ))}
          </View>
        ))}
      </ScrollView>
    </PodThemeContext.Provider>
  )
}

function Preview() {
  const facade = useMemo(() => (view === 'welcome' ? null : previewFacade()), [])
  const theme = params.get('theme')
  if (view === 'glyphs') {
    return <GlyphGallery dark={theme === 'dark'} />
  }
  return (
    <PodChatApp
      facade={facade}
      onPairScan={() => console.info('[pod-preview] pair-scan')}
      onPairPaste={() => console.info('[pod-preview] pair-paste')}
      pickImages={pickDemoScreenshot}
      initialThemeMode={theme === 'system' ? undefined : theme === 'dark' ? 'dark' : 'light'}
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
