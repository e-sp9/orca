// A glyph's colours on the canvas it sits on. A bot's colour that nearly matches the canvas (a black
// glyph in Dark, a host-picked near-white one in Light) flips to the canvas's ink, so every bot
// stays visible in both themes; every other colour is kept as the bot's own. The small mark inside
// then takes white or near-black, whichever stands out more on that fill (dark on amber, white on
// blue).

/**
 * Below this contrast ratio against the canvas, a glyph flips to the canvas's ink. Low enough that
 * only a colour lost in the canvas flips (black in Dark, near-white in Light): a bright amber stays
 * amber on a white canvas, a grey sidebar and a selected row alike.
 */
export const POD_GLYPH_MIN_CONTRAST = 1.4

const LIGHT_INK = '#EDEDEA'
const DARK_INK = '#161616'
/** The mark's two choices. */
export const POD_GLYPH_MARK_LIGHT = '#FFFFFF'
export const POD_GLYPH_MARK_DARK = '#141414'

function channel(value: number): number {
  const scaled = value / 255
  return scaled <= 0.04045 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4
}

/** WCAG relative luminance of a #RRGGBB colour, or null for anything else. */
export function podLuminance(hex: string): number | null {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim())
  if (!match) {
    return null
  }
  const [r, g, b] = [match[1], match[2], match[3]].map((part) =>
    channel(Number.parseInt(part ?? '0', 16))
  )
  return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0)
}

export function podContrastRatio(a: string, b: string): number | null {
  const la = podLuminance(a)
  const lb = podLuminance(b)
  if (la === null || lb === null) {
    return null
  }
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

/** The mark colour that reads best on `fill`: white unless near-black contrasts more. */
export function podGlyphMarkOn(fill: string): string {
  const light = podContrastRatio(POD_GLYPH_MARK_LIGHT, fill)
  const dark = podContrastRatio(POD_GLYPH_MARK_DARK, fill)
  return light !== null && dark !== null && dark > light
    ? POD_GLYPH_MARK_DARK
    : POD_GLYPH_MARK_LIGHT
}

/** The fill and the small mark of a glyph drawn on `canvas`. */
export function podGlyphColors(color: string, canvas: string): { fill: string; mark: string } {
  const ratio = podContrastRatio(color, canvas)
  const darkCanvas = (podLuminance(canvas) ?? 1) < 0.2
  const fill =
    ratio === null || ratio >= POD_GLYPH_MIN_CONTRAST ? color : darkCanvas ? LIGHT_INK : DARK_INK
  return { fill, mark: podGlyphMarkOn(fill) }
}
