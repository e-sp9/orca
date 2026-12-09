// Mounts PodChat on the in-memory host. Query: ?view=list|chat|welcome|glyphs &theme=dark|system
// &bot=<id> &fail=send (every send is refused after a moment, to show a failed send)
// &fail=bots (the bot list fails as a connection switch leaves it) &fail=bots-later (the first list
// answers, later ones fail), both until `window.podPreview.botsFailing` is set false
// &answer=reject|unknown (exercise the card's write and recovery states).
// &threads=many (each bot lists 24 extra chats, to show the chat sheet scrolling).
import { useMemo } from 'react'
import { AppRegistry, ScrollView, Text, View } from 'react-native'
import { createMockPodChat } from '../adapters/mock-pod-chat'
import { POD_GLYPH_PALETTE } from '../core/pod-bot-list'
import type { PodChatFacade } from '../core/pod-chat-facade'
import type { PodGlyphShape, PodImageDraft } from '../core/pod-chat-model'
import { POD_SWITCH_INTERRUPTED, PodReadError } from '../core/pod-read-recovery'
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
  const answer = params.get('answer')
  if (answer === 'reject' || answer === 'unknown') {
    let checking = false
    return {
      ...mock,
      ...many,
      answer: async () => {
        await new Promise((resolve) => setTimeout(resolve, 1200))
        checking = answer === 'unknown'
        return checking
          ? { status: 'unknown' }
          : { status: 'rejected', message: 'ホストが回答を受け付けませんでした' }
      },
      openTranscript: (chatId, listener, onError) => {
        if (!checking) {
          return mock.openTranscript(chatId, listener, onError)
        }
        let unsubscribe: (() => void) | undefined
        const timer = setTimeout(() => {
          checking = false
          unsubscribe = mock.openTranscript(chatId, listener, onError)
        }, 2500)
        return () => {
          clearTimeout(timer)
          unsubscribe?.()
        }
      }
    }
  }
  const fail = params.get('fail')
  if (fail === 'bots' || fail === 'bots-later') {
    // The headless check flips this to let the next read answer (a retry, a pull).
    const control = { botsFailing: fail === 'bots' }
    Object.assign(window, { podPreview: control })
    return {
      ...mock,
      ...many,
      listBots: async () => {
        await new Promise((resolve) => setTimeout(resolve, 300))
        if (control.botsFailing) {
          throw new PodReadError(POD_SWITCH_INTERRUPTED, 'RPC interrupted by connection migration')
        }
        const bots = await mock.listBots()
        control.botsFailing = fail === 'bots-later'
        return bots
      }
    }
  }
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
// The palette, then a black and a grey a host might pick.
const COLORS = [...POD_GLYPH_PALETTE, '#141414', '#52525b']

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
          <View
            key={shape}
            style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}
          >
            <Text style={{ width: 64, color: theme.ink2, fontSize: 12 }}>{shape}</Text>
            {COLORS.map((color) => (
              <PodBotGlyph key={color} glyph={{ shape, color }} size={24} ringColor={theme.bg} />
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
