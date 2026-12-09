// A bot's theme colour: a calm, deep tone taken from its glyph colour, for the fills PodChat sets
// white words or a white arrow on (your own bubble in Dark, the send button). The hue stays the
// bot's own; saturation and lightness are pulled in until white reads at WCAG AA on it. A colour
// with no hue to keep (black, white, a grey) or one that can't be read takes a neutral graphite.
import { podContrastRatio } from './pod-glyph-contrast'

/** What sits on a theme colour. */
export const POD_BOT_THEME_TEXT = '#FFFFFF'
/** WCAG AA for body text. */
export const POD_BOT_THEME_MIN_CONTRAST = 4.5
/** The tone for a bot whose colour has no hue. White on it is about 8.6:1. */
export const POD_BOT_THEME_NEUTRAL = '#4A4A52'

/** A little past AA, so rounding to a hex colour never lands under it. */
const TARGET_CONTRAST = 4.8
/** Below this spread between the channels, a colour reads as a grey. */
const MIN_CHROMA = 0.12
const MAX_SATURATION = 0.7
/** Deep enough for white, light enough to stand off the Dark canvas. */
const MAX_LIGHTNESS = 0.46
const MIN_LIGHTNESS = 0.3
const LIGHTNESS_FLOOR = 0.12
const LIGHTNESS_STEP = 0.01

type Hsl = { h: number; s: number; l: number }

function parseHex(value: string): [number, number, number] | null {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(value.trim())
  if (!match) {
    return null
  }
  return [
    Number.parseInt(match[1] ?? '0', 16) / 255,
    Number.parseInt(match[2] ?? '0', 16) / 255,
    Number.parseInt(match[3] ?? '0', 16) / 255
  ]
}

function toHsl([r, g, b]: [number, number, number]): Hsl {
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  const spread = max - min
  if (spread === 0) {
    return { h: 0, s: 0, l }
  }
  const s = spread / (1 - Math.abs(2 * l - 1))
  const h =
    max === r ? ((g - b) / spread + 6) % 6 : max === g ? (b - r) / spread + 2 : (r - g) / spread + 4
  return { h: h * 60, s, l }
}

function toHex({ h, s, l }: Hsl): string {
  const chroma = (1 - Math.abs(2 * l - 1)) * s
  const sector = h / 60
  const second = chroma * (1 - Math.abs((sector % 2) - 1))
  const [r, g, b] =
    sector < 1
      ? [chroma, second, 0]
      : sector < 2
        ? [second, chroma, 0]
        : sector < 3
          ? [0, chroma, second]
          : sector < 4
            ? [0, second, chroma]
            : sector < 5
              ? [second, 0, chroma]
              : [chroma, 0, second]
  const lift = l - chroma / 2
  const part = (value: number) =>
    Math.round(Math.min(1, Math.max(0, value + lift)) * 255)
      .toString(16)
      .padStart(2, '0')
  return `#${part(r)}${part(g)}${part(b)}`.toUpperCase()
}

/** The theme colour for a bot whose glyph is `color` (#RRGGBB); anything else takes the neutral. */
export function podBotThemeColor(color: string | null | undefined): string {
  const rgb = typeof color === 'string' ? parseHex(color) : null
  if (!rgb || Math.max(...rgb) - Math.min(...rgb) < MIN_CHROMA) {
    return POD_BOT_THEME_NEUTRAL
  }
  const hsl = toHsl(rgb)
  const s = Math.min(hsl.s, MAX_SATURATION)
  let l = Math.min(MAX_LIGHTNESS, Math.max(MIN_LIGHTNESS, hsl.l))
  let tone = toHex({ h: hsl.h, s, l })
  // Yellows and greens are bright at any lightness white can't stand on: step down until it can.
  while (
    (podContrastRatio(POD_BOT_THEME_TEXT, tone) ?? 0) < TARGET_CONTRAST &&
    l > LIGHTNESS_FLOOR
  ) {
    l -= LIGHTNESS_STEP
    tone = toHex({ h: hsl.h, s, l })
  }
  return (podContrastRatio(POD_BOT_THEME_TEXT, tone) ?? 0) >= POD_BOT_THEME_MIN_CONTRAST
    ? tone
    : POD_BOT_THEME_NEUTRAL
}
