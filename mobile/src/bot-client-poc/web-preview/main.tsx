// Mounts PodChat on the in-memory host. Query: ?view=list|chat|welcome|glyphs &theme=dark|system
// (&gallery=colors with view=glyphs: every shape in every colour; &gallery=pictures: the demo
// host's desktop pictures at each size, on each canvas they are drawn on)
// &bot=<id> &fail=send (every send is refused after a moment, to show a failed send)
// &fail=bots (the bot list fails as a connection switch leaves it) &fail=bots-later (the first list
// answers, later ones fail), both until `window.podPreview.botsFailing` is set false
// &answer=reject|unknown (exercise the card's write and recovery states).
// &threads=many (each bot lists 24 extra past chats, to show the chat sheet's history scrolling).
// &attach=large|tall|broken (what the ＋ picks: a photo to shrink, a screenshot to cut, no image).
// &pins=<0-9> (how many bots are pinned; three without it) &groups=1 (four demo groups;
// groups=12: the most sections there can be) &group=<group id> (the group pill picked)
// &collapsed=<section id,…> (folded sections)
// &conn=connecting|reconnecting|disconnected|auth-failed|timeout (retry restores the demo link)
// &host=offline|reconnecting (keep loaded bots) &bots=<count> (limit the number of demo bots) &slowStart=1 (a new chat takes a
// moment, to show the ＋ sheet's waiting face)
// &usage=normal|tight|limit|partial|empty|stale|loading|unreadable|refresh-fail|multi|switch-fail|held-fail|held-later|none
// (the AI usage the demo host reports: calm, little left, a limit hit, a failed provider, nothing
// set up, an old reading, never read, unreadable, a failing 今すぐ更新, several Claude logins to
// compare and switch, the same with a switch whose answer never comes, or whose list couldn't be
// read again until 今すぐ更新, or a host that tells none)
// &avatars=1 (a few bots whose look was picked by hand) &fontScale=1.35 (the phone's text size setting: text
// grows, the layout's own reading of the scale stays 1). Reading aloud runs the real speech worker;
// &speechLog=1 keeps its timings and audio on `window.podSpeechLog` for the headless audio check.
// With any of pins / groups / avatars the three are kept in memory, so a preview never reads or
// leaves anything in the browser's storage; without them they persist as the app's demo does.
import { useState, useMemo } from 'react'
import { AppRegistry, ScrollView, Text, View } from 'react-native'
import {
  POD_DEMO_PIN_ORDER,
  POD_DEMO_PINNED_IDS,
  podDemoAvatars,
  podDemoGroups
} from '../adapters/mock-pod-chat-demo-organize'
import type { PodPickedImages } from '../core/pod-chat-model'
import { createPodImageCanvasBridge } from '../core/pod-image-canvas-bridge'
import { podImageCanvasPage } from '../core/pod-image-canvas-page'
import {
  podFitImage,
  podImageDraft,
  podImageFailureText,
  type PodImageCanvas
} from '../core/pod-image-fit'
import { DEMO_BOT_AVATARS, demoBotAvatarPng } from '../adapters/mock-pod-chat-demo-avatars'
import { preparePodAvatar } from '../core/pod-avatar-upload'
import { POD_GLYPH_PALETTE, POD_SHAPE_LABELS, POD_SHAPES } from '../core/pod-shapes'
import { createPodMemoryStore } from '../core/pod-stored'
import { PodBotGlyph } from '../ui/PodBotGlyph'
import { PodHealthProvider } from '../ui/pod-health-context'
import { previewHealth } from './preview-health'
import { PodChatApp } from '../ui/PodChatApp'
import { podTheme, PodThemeContext } from '../ui/pod-theme'
import { previewFacade } from './preview-facade'
import { previewAlerts } from './preview-alerts'
import { previewSpeech } from './preview-speech'
import { PodSpeechProvider } from '../ui/pod-speech-context'
import type { PodAlertTarget } from '../core/pod-notify-model'

const params = new URLSearchParams(window.location.search)
const view = params.get('view')

let shots = 0

/** The same canvas page the phone's hidden WebView holds, in an iframe. */
function previewCanvas(): PodImageCanvas {
  let frame: HTMLIFrameElement | null = null
  const bridge = createPodImageCanvasBridge({
    wake: (generation) => {
      if (frame) {
        return
      }
      frame = document.createElement('iframe')
      frame.style.display = 'none'
      frame.srcdoc = podImageCanvasPage(generation)
      document.body.append(frame)
    },
    reset: () => {
      frame?.remove()
      frame = null
    },
    send: (command) => {
      const page = frame?.contentWindow
      if (!page || !('podImageCanvas' in page) || typeof page.podImageCanvas !== 'function') {
        throw new Error('The image canvas is not mounted')
      }
      page.podImageCanvas(command)
    }
  })
  window.addEventListener('message', (event) => {
    if (
      frame &&
      event.source === frame.contentWindow &&
      event.origin === window.location.origin &&
      typeof event.data === 'string'
    ) {
      bridge.receive(event.data, bridge.generation)
    }
  })
  return bridge.canvas
}

const canvas = previewCanvas()

/** A made-up picture as PNG base64: a small screenshot, or with &attach= a photo too large to send
 *  as it is (`large`), a screenshot too tall for one image (`tall`), or bytes that are no image
 *  (`broken`). */
function demoPicture(): string {
  const kind = params.get('attach')
  if (kind === 'unsupported') {
    return btoa('this is not an image')
  }
  if (kind === 'source-limit') {
    return 'AAAA'.repeat(6 * 1024 * 1024 + 1)
  }
  if (kind === 'broken' || kind === 'pixel-limit') {
    const header = Uint8Array.of(
      137,
      80,
      78,
      71,
      13,
      10,
      26,
      10,
      0,
      0,
      0,
      13,
      73,
      72,
      68,
      82,
      0,
      0,
      0,
      32,
      0,
      0,
      0,
      32
    )
    if (kind === 'pixel-limit') {
      const dimensions = new DataView(header.buffer)
      dimensions.setUint32(16, 8000)
      dimensions.setUint32(20, 8000)
    }
    return btoa(String.fromCharCode(...header))
  }
  const [width, height] =
    kind === 'large' ? [4000, 3000] : kind === 'tall' ? [1080, 7000] : [320, 200]
  const drawing = document.createElement('canvas')
  drawing.width = width
  drawing.height = height
  const context = drawing.getContext('2d')
  if (context) {
    context.fillStyle = '#18181b'
    context.fillRect(0, 0, width, height)
    for (let y = 16; y < height; y += 180) {
      context.fillStyle = '#27272a'
      context.fillRect(16, y, width - 32, 28)
      context.fillStyle = '#ef4444'
      context.fillRect(16, y + 68, width - 32, 48)
      context.fillStyle = '#fca5a5'
      context.font = '12px monospace'
      context.fillText(`403 validation_error @${y}`, 28, y + 96)
    }
  }
  const dataUri = drawing.toDataURL('image/png')
  return dataUri.slice(dataUri.indexOf(',') + 1)
}

/** Stands in for the photo picker; the picture then takes the phone's own path to the draft. */
async function pickDemoScreenshot(room: number): Promise<PodPickedImages> {
  try {
    if (params.has('slowAttach')) {
      await new Promise((resolve) => setTimeout(resolve, 1500))
    }
    const fitted = await podFitImage({ base64: demoPicture() }, canvas, room)
    return {
      images: fitted.map((each) => {
        shots += 1
        return podImageDraft(each, `demo-shot-${shots}`)
      })
    }
  } catch (failure) {
    return { images: [], failure: podImageFailureText(failure) }
  }
}

// The palette, then a black and a grey a host might pick.
const COLORS = [...POD_GLYPH_PALETTE, '#141414', '#52525b']
// A header pill, the "取り組み中" row, a list row, the pinned stage and the profile.
const SIZES = [24, 28, 44, 72, 88]

/** The demo host's desktop pictures, each with the look PodChat reads from its pixels. */
const PICTURES = Object.keys(DEMO_BOT_AVATARS).flatMap((botId) => {
  const png = demoBotAvatarPng(botId)
  if (!png) {
    return []
  }
  const uri = `data:image/png;base64,${png}`
  const picture = preparePodAvatar(uri)
  return picture ? [{ botId, ...picture }] : []
})

/**
 * Every shape on the canvas of the chosen theme: each at the sizes PodChat draws it (a different
 * palette colour per size), then in every colour at &size= (28 px unless given); or with
 * &gallery=pictures the desktop pictures at every size on the canvas, a sheet and a selected tile.
 */
function GlyphGallery({ dark }: { dark: boolean }) {
  const theme = podTheme(dark ? 'dark' : 'light')
  const size = Number(params.get('size')) || 28
  const mode = params.get('gallery') ?? 'sizes'
  const label = (text: string) => (
    <Text style={{ width: 64, color: theme.ink2, fontSize: 12 }}>{text}</Text>
  )
  if (mode === 'pictures') {
    return (
      <PodThemeContext.Provider value={theme}>
        <ScrollView
          style={{ flex: 1, backgroundColor: theme.bg }}
          contentContainerStyle={{ padding: 16, gap: 12 }}
        >
          {PICTURES.map((picture) =>
            [theme.bg, theme.surfaceSoft, theme.surfaceHover].map((canvas) => (
              <View
                key={`${picture.botId}-${canvas}`}
                style={{
                  flexDirection: 'row',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  gap: 8,
                  padding: 6,
                  borderRadius: 12,
                  backgroundColor: canvas
                }}
              >
                {label(`${picture.botId} ${picture.tone}`)}
                {SIZES.map((each) => (
                  <PodBotGlyph
                    key={each}
                    glyph={{ shape: 'capsule', color: picture.color ?? '#7C5CFC', picture }}
                    size={each}
                    ringColor={canvas}
                  />
                ))}
              </View>
            ))
          )}
        </ScrollView>
      </PodThemeContext.Provider>
    )
  }
  return (
    <PodThemeContext.Provider value={theme}>
      <ScrollView
        style={{ flex: 1, backgroundColor: theme.bg }}
        contentContainerStyle={{ padding: 16, gap: 12 }}
      >
        {POD_SHAPES.map((shape, row) => (
          <View
            key={shape}
            style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}
          >
            {label(POD_SHAPE_LABELS[shape])}
            {mode === 'colors'
              ? COLORS.map((color) => (
                  <PodBotGlyph
                    key={color}
                    glyph={{ shape, color }}
                    size={size}
                    ringColor={theme.bg}
                  />
                ))
              : SIZES.map((each, index) => (
                  <PodBotGlyph
                    key={each}
                    glyph={{ shape, color: COLORS[(row + index * 5) % COLORS.length] ?? '#7C5CFC' }}
                    size={each}
                    ringColor={theme.bg}
                  />
                ))}
          </View>
        ))}
      </ScrollView>
    </PodThemeContext.Provider>
  )
}

/**
 * `&fontScale=1.35`: the phone's text size setting, which a browser doesn't have. react-native-web
 * keeps every style as a rule of a style sheet, so each rule's font size and line height is scaled
 * once, as soon as the rule is there (and before the screen that added it is painted).
 */
function applyFontScale(scale: number): void {
  const done = new WeakSet<CSSRule>()
  const scaled = (value: string) =>
    value.endsWith('px') ? `${Number.parseFloat(value) * scale}px` : value
  const pass = () => {
    for (const sheet of Array.from(document.styleSheets)) {
      for (const rule of Array.from(sheet.cssRules)) {
        if (rule instanceof CSSStyleRule && !done.has(rule)) {
          done.add(rule)
          rule.style.fontSize = scaled(rule.style.fontSize)
          rule.style.lineHeight = scaled(rule.style.lineHeight)
        }
      }
    }
  }
  pass()
  new MutationObserver(pass).observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['class']
  })
}

/** The four demo groups and eight more: as many sections as can be made. */
function podDemoGroupsFull(collapsed: readonly string[]): ReturnType<typeof podDemoGroups> {
  const demo = podDemoGroups(collapsed)
  const more = ['調査', '運用', 'レビュー', '週次', '家計', '読書', '旅行', '学習']
  return {
    ...demo,
    groups: [...demo.groups, ...more.map((name, index) => ({ id: `demo-more-${index}`, name }))]
  }
}

/** The pins, groups and avatars a preview asked for, each kept in memory only. */
function previewOrganize() {
  if (!['pins', 'groups', 'avatars', 'group', 'collapsed'].some((name) => params.has(name))) {
    return { initialPinnedIds: POD_DEMO_PINNED_IDS }
  }
  const pins = params.has('pins') ? Math.max(0, Number(params.get('pins')) || 0) : 3
  const collapsed = (params.get('collapsed') ?? '').split(',').filter((id) => id.length > 0)
  return {
    initialPinnedIds: POD_DEMO_PIN_ORDER.slice(0, pins),
    pinnedStore: { load: async () => null, save: async () => {} },
    initialGroups:
      params.get('groups') === '12'
        ? podDemoGroupsFull(collapsed)
        : params.get('groups') === '1'
          ? podDemoGroups(collapsed)
          : undefined,
    groupStore: createPodMemoryStore<ReturnType<typeof podDemoGroups>>(),
    initialGroupId: params.get('group') ?? undefined,
    initialAvatars: params.get('avatars') === '1' ? podDemoAvatars() : undefined,
    avatarStore: createPodMemoryStore<ReturnType<typeof podDemoAvatars>>()
  }
}

function Preview() {
  const facade = useMemo(() => (view === 'welcome' ? null : previewFacade(params)), [])
  const [target, setTarget] = useState<PodAlertTarget | null>(null)
  const presenter = useMemo(() => previewAlerts(params, setTarget), [])
  const organize = useMemo(() => previewOrganize(), [])
  const health = useMemo(() => previewHealth(params.get('health')), [])
  const speech = useMemo(() => previewSpeech(params.get('speechLog') === '1'), [])
  const theme = params.get('theme')
  if (view === 'glyphs') {
    return <GlyphGallery dark={theme === 'dark'} />
  }
  return (
    <PodHealthProvider value={health ? { bridge: health } : undefined}>
      <PodSpeechProvider value={speech}>
        <PodChatApp
          facade={facade}
          presenter={presenter}
          alertTarget={target}
          onAlertHandled={() => setTarget(null)}
          onPairScan={() => console.info('[pod-preview] pair-scan')}
          onPairPaste={() => console.info('[pod-preview] pair-paste')}
          pickImages={pickDemoScreenshot}
          initialThemeMode={theme === 'system' ? undefined : theme === 'dark' ? 'dark' : 'light'}
          initialBotId={params.get('bot') ?? undefined}
          initialView={view === 'chat' ? 'chat' : 'list'}
          {...organize}
        />
      </PodSpeechProvider>
    </PodHealthProvider>
  )
}

AppRegistry.registerComponent('PodChatPreview', () => Preview)
AppRegistry.runApplication('PodChatPreview', {
  // @ts-expect-error -- react-native-web mounts into a DOM node; the native typings want a number.
  rootTag: document.getElementById('root')
})

const fontScale = Number(params.get('fontScale'))
if (Number.isFinite(fontScale) && fontScale > 0 && fontScale !== 1) {
  applyFontScale(fontScale)
}
