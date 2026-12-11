// The twelve shapes, drawn on a 48 × 48 board: small solid objects in the bot's colour, each with
// one quiet inner cut (a facet, a half, a core, a band) in a step lighter or deeper tone. No faces, no
// points sharp enough to read as a sign, no glossy highlights: PodChat's own flat objects, each
// readable down to a 24 px header pill.
import { Circle, Path, Rect } from 'react-native-svg'
import type { PodShapeId } from '../core/pod-chat-model'
import type { PodShapeColors } from '../core/pod-shape-colors'

type Point = [x: number, y: number, radius: number]

const round = (value: number) => Math.round(value * 100) / 100

/** A polygon whose corners are each rounded by their own radius (a reflex corner rounds inward). */
function roundedPolygon(points: readonly Point[]): string {
  const corner = (index: number) => {
    const [x, y, radius] = points[index] ?? [0, 0, 0]
    const [px, py] = points[(index - 1 + points.length) % points.length] ?? [0, 0, 0]
    const [nx, ny] = points[(index + 1) % points.length] ?? [0, 0, 0]
    const toPrevious = Math.hypot(px - x, py - y) || 1
    const toNext = Math.hypot(nx - x, ny - y) || 1
    return {
      start: [x + ((px - x) / toPrevious) * radius, y + ((py - y) / toPrevious) * radius],
      vertex: [x, y],
      end: [x + ((nx - x) / toNext) * radius, y + ((ny - y) / toNext) * radius]
    }
  }
  const first = corner(0)
  let path = `M${round(first.end[0] ?? 0)} ${round(first.end[1] ?? 0)}`
  for (let step = 1; step <= points.length; step += 1) {
    const { start, vertex, end } = corner(step % points.length)
    path += `L${round(start[0] ?? 0)} ${round(start[1] ?? 0)}`
    path += `Q${round(vertex[0] ?? 0)} ${round(vertex[1] ?? 0)} ${round(end[0] ?? 0)} ${round(end[1] ?? 0)}`
  }
  return `${path}Z`
}

/** A capsule along `angle` (degrees, screen space); `half` draws only its far half from the centre. */
function capsule(length: number, radius: number, angle: number, half = false): string {
  const theta = (angle * Math.PI) / 180
  const [ux, uy] = [Math.cos(theta), Math.sin(theta)]
  const [nx, ny] = [-uy, ux]
  const reach = length / 2 - radius
  const from = half ? [24, 24] : [24 - ux * reach, 24 - uy * reach]
  const to = [24 + ux * reach, 24 + uy * reach]
  const at = (point: number[], side: number) =>
    `${round((point[0] ?? 0) + nx * radius * side)} ${round((point[1] ?? 0) + ny * radius * side)}`
  const arc = `A${radius} ${radius} 0 0 0`
  return half
    ? `M${at(from, 1)}L${at(to, 1)}${arc} ${at(to, -1)}L${at(from, -1)}Z`
    : `M${at(from, 1)}L${at(to, 1)}${arc} ${at(to, -1)}L${at(from, -1)}${arc} ${at(from, 1)}Z`
}

const DIAMOND = roundedPolygon([
  [24, 3.5, 5],
  [42.5, 24, 5],
  [24, 44.5, 5],
  [5.5, 24, 5]
])
// The diamond's upper half, along its rounded side corners: the lighter facet.
const DIAMOND_FACET =
  'M7.18 24Q7.18 22.15 8.85 20.29L20.65 7.21Q24 3.5 27.35 7.21L39.15 20.29Q40.82 22.15 40.82 24Z'
const HEXAGON = roundedPolygon(
  [-90, -30, 30, 90, 150, 210].map((degrees): Point => {
    const theta = (degrees * Math.PI) / 180
    return [24 + 20.5 * Math.cos(theta), 24 + 20.5 * Math.sin(theta), 4.5]
  })
)
// Five rounded blocks in a plus, a hair apart: a building block, not a sign.
const CROSS_BLOCKS: ReadonlyArray<[x: number, y: number]> = [
  [18.25, 5],
  [5, 18.25],
  [31.5, 18.25],
  [18.25, 31.5]
]
// Four broad, fully rounded arms: a soft block, never a twinkle.
const SPARK = roundedPolygon([
  [24, 4, 10],
  [31.5, 16.5, 3.5],
  [44, 24, 10],
  [31.5, 31.5, 3.5],
  [24, 44, 10],
  [16.5, 31.5, 3.5],
  [4, 24, 10],
  [16.5, 16.5, 3.5]
])
const SMALL_DIAMOND = roundedPolygon([
  [24, 19.5, 1.2],
  [28.5, 24, 1.2],
  [24, 28.5, 1.2],
  [19.5, 24, 1.2]
])
const DROPLET =
  'M22.2 6.4Q24 4.3 25.8 6.4C31.2 12.4 38.5 20.2 38.5 29A14.5 14.5 0 0 1 9.5 29C9.5 20.2 16.8 12.4 22.2 6.4Z'
const DROPLET_LEVEL = 'M9.81 32A14.5 14.5 0 0 0 38.19 32Z'
// Two smooth stones side by side, the small one lighter and set off from the big one by a hairline
// of the canvas.
const PEBBLE =
  'M5 26C5 18 11 13 20 13C29.5 13 35 18.5 35 25.5C35 32.5 28.5 37 19.5 37C10.5 37 5 33 5 26Z'
const PEBBLE_SMALL =
  'M28 30.5C28 26 31.5 23.5 36 23.5C40.5 23.5 44 26 44 30C44 34 40.5 36.5 36 36.5C31.5 36.5 28 34.5 28 30.5Z'

/** One shape; `canvas` is what it sits on (the orbit's moon is cut out of its ring in it). */
export function PodShape(props: { shape: PodShapeId; colors: PodShapeColors; canvas: string }) {
  const { body, cut } = props.colors
  switch (props.shape) {
    case 'capsule':
      return (
        <>
          <Path d={capsule(42, 10.5, -45)} fill={body} />
          <Path d={capsule(42, 10.5, -45, true)} fill={cut} />
        </>
      )
    case 'monolith':
      return (
        <>
          <Rect x={11} y={4} width={26} height={40} rx={9} fill={body} />
          <Rect x={17} y={34} width={14} height={3.4} rx={1.7} fill={cut} />
        </>
      )
    case 'prism':
      return (
        <>
          <Path d={DIAMOND} fill={body} />
          <Path d={DIAMOND_FACET} fill={cut} />
        </>
      )
    case 'orbit':
      return (
        <>
          <Circle cx={24} cy={24} r={14} stroke={body} strokeWidth={7.5} fill="none" />
          <Circle cx={33.9} cy={14.1} r={5.6} fill={cut} stroke={props.canvas} strokeWidth={2.6} />
        </>
      )
    case 'quatro':
      return (
        <>
          {[
            [15, 15],
            [33, 15],
            [15, 33],
            [33, 33]
          ].map(([cx, cy]) => (
            <Circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={9.5} fill={body} />
          ))}
          <Rect x={15} y={15} width={18} height={18} fill={body} />
          <Path d={SMALL_DIAMOND} fill={cut} />
        </>
      )
    case 'hexagon':
      return (
        <>
          <Path d={HEXAGON} fill={body} />
          <Circle cx={24} cy={24} r={7} fill={cut} />
        </>
      )
    case 'stack':
      return (
        <>
          <Rect x={12} y={7} width={24} height={9.5} rx={4.75} fill={cut} />
          <Rect x={6.5} y={19.25} width={35} height={9.5} rx={4.75} fill={body} />
          <Rect x={9.5} y={31.5} width={29} height={9.5} rx={4.75} fill={body} />
        </>
      )
    case 'droplet':
      return (
        <>
          <Path d={DROPLET} fill={body} />
          <Path d={DROPLET_LEVEL} fill={cut} />
        </>
      )
    case 'cross':
      return (
        <>
          {CROSS_BLOCKS.map(([x, y]) => (
            <Rect key={`${x}-${y}`} x={x} y={y} width={11.5} height={11.5} rx={3.6} fill={body} />
          ))}
          <Rect x={18.25} y={18.25} width={11.5} height={11.5} rx={3.6} fill={cut} />
        </>
      )
    case 'dome':
      return (
        <>
          <Path
            d="M8 37.5Q4.5 37.5 4.5 34A19.5 19.5 0 0 1 43.5 34Q43.5 37.5 40 37.5Z"
            fill={body}
          />
          <Path d="M15 37.5A9 9 0 0 1 33 37.5Z" fill={cut} />
        </>
      )
    case 'spark':
      return (
        <>
          <Path d={SPARK} fill={body} />
          <Path d={SMALL_DIAMOND} fill={cut} />
        </>
      )
    case 'pebble':
      return (
        <>
          <Path d={PEBBLE} fill={body} />
          <Path d={PEBBLE_SMALL} fill={cut} stroke={props.canvas} strokeWidth={2.4} />
        </>
      )
  }
}
