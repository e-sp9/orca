// A shape's two colours, both from the bot's one colour and the canvas it sits on: the solid body,
// and the quiet inner cut (a facet, a band, a core) one step lighter, or one step deeper on a pale
// body, so it reads as part of the object and never as a mark drawn on it.
import { podContrastRatio, podGlyphColors, podLuminance } from './pod-glyph-contrast'

export type PodShapeColors = {
  body: string
  /** The inner cut: a facet, a band or a core. */
  cut: string
}

/** The cut stays at least this far off the body, so it shows at a 24 px header pill too. */
export const POD_SHAPE_CUT_MIN_CONTRAST = 1.25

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

export function podShapeColors(color: string, canvas: string): PodShapeColors {
  // A colour lost in its canvas (black in Dark) flips to the canvas's ink, as it always has.
  const body = podGlyphColors(color, canvas).fill
  const pale = (podLuminance(body) ?? 0) > 0.5
  const toward = pale ? '#000000' : '#FFFFFF'
  let amount = pale ? 0.14 : 0.3
  let cut = podMixColor(body, toward, amount)
  while ((podContrastRatio(cut, body) ?? 0) < POD_SHAPE_CUT_MIN_CONTRAST && amount < 0.6) {
    amount += 0.04
    cut = podMixColor(body, toward, amount)
  }
  return { body, cut }
}
