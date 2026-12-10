// A Pod Pal's colours, all taken from its one body colour and the canvas it sits on: a light tone
// for muzzles and face windows, the ink of its eyes, a soft cheek, and the warm accents (a beak, a
// crown, a leaf) picked so they never melt into the body or the canvas.
import { podContrastRatio, podGlyphColors, podLuminance } from './pod-glyph-contrast'

export type PodPalColors = {
  body: string
  /** Muzzles, inner ears and face windows. */
  light: string
  /** Eyes and mouth drawn on the body. */
  ink: string
  /** Eyes and mouth drawn on the light tone. */
  inkOnLight: string
  /** Cheeks on the body. */
  blush: string
  /** Cheeks on the light tone. */
  rosy: string
  /** A beak: it sits on the body or the light tone. */
  beak: string
  /** A crown or an antenna ball: it stands on the body against the canvas. */
  gold: string
  /** A sprout's leaves. */
  leaf: string
}

export const POD_PAL_INK = '#1D1B26'
const WHITE = '#FFFFFF'
/** Under this against the body, dark eyes would be lost: they turn white. */
const INK_MIN_CONTRAST = 2.6
/** An accent (a beak, a crown, a leaf) stands at least this far off what is around it. */
export const POD_PAL_ACCENT_MIN_CONTRAST = 1.4
const GOLDS: readonly [string, ...string[]] = ['#FFB81F', '#FFD666', '#C77700']
const LEAVES: readonly [string, ...string[]] = ['#4FC95B', '#1F7A3D', '#B6E36C']

function channels(hex: string): [number, number, number] {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim())
  return [
    Number.parseInt(match?.[1] ?? 'ff', 16),
    Number.parseInt(match?.[2] ?? 'ff', 16),
    Number.parseInt(match?.[3] ?? 'ff', 16)
  ]
}

/** `amount` of `b` stirred into `a` (0 keeps a, 1 gives b). */
export function podMixColor(a: string, b: string, amount: number): string {
  const from = channels(a)
  const to = channels(b)
  const part = (index: number) =>
    Math.round((from[index] ?? 0) + ((to[index] ?? 0) - (from[index] ?? 0)) * amount)
      .toString(16)
      .padStart(2, '0')
  return `#${part(0)}${part(1)}${part(2)}`.toUpperCase()
}

function inkOn(fill: string): string {
  return (podContrastRatio(POD_PAL_INK, fill) ?? 0) >= INK_MIN_CONTRAST ? POD_PAL_INK : WHITE
}

/** The first choice that stands off both neighbours, else the one that stands off them most. */
function accent(choices: readonly [string, ...string[]], a: string, b: string): string {
  let best = choices[0]
  let bestScore = -1
  for (const choice of choices) {
    const score = Math.min(podContrastRatio(choice, a) ?? 0, podContrastRatio(choice, b) ?? 0)
    if (score >= POD_PAL_ACCENT_MIN_CONTRAST) {
      return choice
    }
    if (score > bestScore) {
      best = choice
      bestScore = score
    }
  }
  return best
}

export function podPalColors(color: string, canvas: string): PodPalColors {
  // A colour lost in its canvas (black in Dark) flips to the canvas's ink, as it always has.
  const body = podGlyphColors(color, canvas).fill
  const pale = (podLuminance(body) ?? 0) > 0.6
  const light = pale ? podMixColor(body, '#000000', 0.14) : podMixColor(body, WHITE, 0.84)
  const ink = inkOn(body)
  return {
    body,
    light,
    ink,
    inkOnLight: inkOn(light),
    blush: pale ? podMixColor(body, '#FF7A9A', 0.42) : podMixColor(body, WHITE, 0.4),
    rosy: podMixColor(light, '#FF6B8E', 0.5),
    beak: accent(GOLDS, body, light),
    gold: accent(GOLDS, body, canvas),
    leaf: accent(LEAVES, body, canvas)
  }
}
