// The twelve Pod Pals, drawn on a 48 × 48 board: a plump round body in the bot's colour with the
// one feature that names it (ears, a crest, two leaves, a crown, an antenna) and a small friendly
// face: round eyes with a glint or smiling arcs, a little mouth or beak, soft cheeks. All PodChat's
// own drawings; each is symmetric and keeps its face whole down to a 24 px header pill.
import { Circle, Ellipse, Path, Rect } from 'react-native-svg'
import type { PodPalMotif } from '../core/pod-chat-model'
import { POD_PAL_INK, type PodPalColors } from '../core/pod-pal-colors'

type Pal = { c: PodPalColors }

/** Two round eyes, each with a small glint up and to the left. On a body too dark for dark eyes
 *  they are white with a dark pupil instead. */
function Eyes(props: { left: number; right: number; y: number; r?: number; ink: string }) {
  const r = props.r ?? 2.9
  const dark = props.ink === POD_PAL_INK
  return (
    <>
      {[props.left, props.right].map((x) => (
        <Circle key={x} cx={x} cy={props.y} r={r} fill={props.ink} />
      ))}
      {[props.left, props.right].map((x) => (
        <Circle
          key={`glint-${x}`}
          cx={dark ? x - r * 0.34 : x}
          cy={dark ? props.y - r * 0.38 : props.y + r * 0.08}
          r={dark ? r * 0.36 : r * 0.56}
          fill={dark ? '#FFFFFF' : POD_PAL_INK}
        />
      ))}
    </>
  )
}

/** Two smiling arcs. */
function SmileEyes(props: { left: number; right: number; y: number; ink: string }) {
  const arc = (x: number) =>
    `M${x - 3.1} ${props.y + 1.3}Q${x} ${props.y - 3.3} ${x + 3.1} ${props.y + 1.3}`
  return (
    <Path
      d={`${arc(props.left)}${arc(props.right)}`}
      stroke={props.ink}
      strokeWidth={2.1}
      strokeLinecap="round"
      fill="none"
    />
  )
}

function Smile(props: { x: number; y: number; half?: number; ink: string }) {
  const half = props.half ?? 2.7
  return (
    <Path
      d={`M${props.x - half} ${props.y}Q${props.x} ${props.y + half * 1.15} ${props.x + half} ${props.y}`}
      stroke={props.ink}
      strokeWidth={1.8}
      strokeLinecap="round"
      fill="none"
    />
  )
}

function Cheeks(props: { left: number; right: number; y: number; color: string }) {
  return (
    <>
      <Ellipse cx={props.left} cy={props.y} rx={3.1} ry={2.1} fill={props.color} />
      <Ellipse cx={props.right} cy={props.y} rx={3.1} ry={2.1} fill={props.color} />
    </>
  )
}

function Cat({ c }: Pal) {
  return (
    <>
      <Path d="M6.4 26L8 9.6C8.2 7.3 10.5 6.3 12.4 7.7L23.5 15.8Z" fill={c.body} />
      <Path d="M41.6 26L40 9.6C39.8 7.3 37.5 6.3 35.6 7.7L24.5 15.8Z" fill={c.body} />
      <Path
        d="M11.4 19.4L12 12.6L17.6 16.6ZM36.6 19.4L36 12.6L30.4 16.6Z"
        fill={c.light}
        stroke={c.light}
        strokeWidth={1.8}
        strokeLinejoin="round"
      />
      <Ellipse cx={24} cy={28.6} rx={19.6} ry={15.9} fill={c.body} />
      <Eyes left={16.4} right={31.6} y={27.6} ink={c.ink} />
      <Path
        d="M20.5 31.9q1.75 2.5 3.5 0q1.75 2.5 3.5 0"
        stroke={c.ink}
        strokeWidth={1.7}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
      <Cheeks left={10.6} right={37.4} y={32.6} color={c.blush} />
    </>
  )
}

function Bear({ c }: Pal) {
  return (
    <>
      <Circle cx={10.6} cy={13.4} r={6.8} fill={c.body} />
      <Circle cx={37.4} cy={13.4} r={6.8} fill={c.body} />
      <Circle cx={10.6} cy={13.4} r={3.1} fill={c.light} />
      <Circle cx={37.4} cy={13.4} r={3.1} fill={c.light} />
      <Ellipse cx={24} cy={27.6} rx={19.2} ry={17} fill={c.body} />
      <Ellipse cx={24} cy={33} rx={8.2} ry={6.3} fill={c.light} />
      <Ellipse cx={24} cy={30.4} rx={2.5} ry={1.8} fill={c.inkOnLight} />
      <Smile x={24} y={33.5} half={2.3} ink={c.inkOnLight} />
      <Eyes left={15} right={33} y={25.6} ink={c.ink} />
      <Cheeks left={9.8} right={38.2} y={31.6} color={c.blush} />
    </>
  )
}

function Bunny({ c }: Pal) {
  return (
    <>
      <Rect
        x={11.2}
        y={1.8}
        width={9.2}
        height={24}
        rx={4.6}
        fill={c.body}
        transform="rotate(-9 15.8 24)"
      />
      <Rect
        x={27.6}
        y={1.8}
        width={9.2}
        height={24}
        rx={4.6}
        fill={c.body}
        transform="rotate(9 32.2 24)"
      />
      <Rect
        x={13.9}
        y={5.4}
        width={3.8}
        height={13}
        rx={1.9}
        fill={c.light}
        transform="rotate(-9 15.8 24)"
      />
      <Rect
        x={30.3}
        y={5.4}
        width={3.8}
        height={13}
        rx={1.9}
        fill={c.light}
        transform="rotate(9 32.2 24)"
      />
      <Ellipse cx={24} cy={31.4} rx={18} ry={13.9} fill={c.body} />
      <Eyes left={17.2} right={30.8} y={30} ink={c.ink} />
      <Smile x={24} y={33.6} ink={c.ink} />
      <Cheeks left={11.4} right={36.6} y={35} color={c.blush} />
    </>
  )
}

function Bird({ c }: Pal) {
  return (
    <>
      <Path
        d="M19.6 13.5C17.6 9.6 18.6 6 21.4 4.4C21.2 6.6 22 8.4 23.4 9.6C23.4 6.6 25 4 28 3C27.2 5.6 27.6 8 28.8 9.8C29.6 8.4 30.8 7.6 32.4 7.6C30.8 9.6 30.2 11.6 30.4 13.5Z"
        fill={c.body}
      />
      <Ellipse cx={24} cy={27.8} rx={18.8} ry={17} fill={c.body} />
      <Path
        d="M24 28.2L27.4 30.9L24 33.6L20.6 30.9Z"
        fill={c.beak}
        stroke={c.beak}
        strokeWidth={1.3}
        strokeLinejoin="round"
      />
      <Eyes left={15.6} right={32.4} y={26.4} ink={c.ink} />
      <Cheeks left={11} right={37} y={32} color={c.blush} />
    </>
  )
}

function Fox({ c }: Pal) {
  return (
    <>
      <Path d="M5.2 27L6.6 7.4C6.8 5 9.2 4 11 5.5L24.4 16.4Z" fill={c.body} />
      <Path d="M42.8 27L41.4 7.4C41.2 5 38.8 4 37 5.5L23.6 16.4Z" fill={c.body} />
      <Path
        d="M10 18.4L10.6 11.4L16.6 16.2ZM38 18.4L37.4 11.4L31.4 16.2Z"
        fill={c.light}
        stroke={c.light}
        strokeWidth={1.6}
        strokeLinejoin="round"
      />
      <Ellipse cx={24} cy={28.8} rx={19.6} ry={15.2} fill={c.body} />
      <Path
        d="M4.9 31.6A19.6 15.2 0 0 0 43.1 31.6C36.4 30.2 29.6 32 24 36.6C18.4 32 11.6 30.2 4.9 31.6Z"
        fill={c.light}
      />
      <Ellipse cx={24} cy={36.8} rx={2.3} ry={1.7} fill={c.inkOnLight} />
      <SmileEyes left={15.4} right={32.6} y={26} ink={c.ink} />
    </>
  )
}

function Owl({ c }: Pal) {
  return (
    <>
      <Path d="M7.4 21L7.2 11C7.2 9.2 9 8.3 10.5 9.3L18.4 14.4Z" fill={c.body} />
      <Path d="M40.6 21L40.8 11C40.8 9.2 39 8.3 37.5 9.3L29.6 14.4Z" fill={c.body} />
      <Ellipse cx={24} cy={27.8} rx={18.2} ry={16.8} fill={c.body} />
      <Circle cx={15.9} cy={25.6} r={7.9} fill={c.light} />
      <Circle cx={32.1} cy={25.6} r={7.9} fill={c.light} />
      <Eyes left={16.6} right={31.4} y={26} r={3.2} ink={c.inkOnLight} />
      <Path
        d="M24 30.4L26.5 33.9Q24 35.5 21.5 33.9Z"
        fill={c.beak}
        stroke={c.beak}
        strokeWidth={1.2}
        strokeLinejoin="round"
      />
    </>
  )
}

function Sprout({ c }: Pal) {
  return (
    <>
      <Path d="M24 17V11.6" stroke={c.leaf} strokeWidth={2.4} strokeLinecap="round" />
      <Path d="M24 12.2C19.6 12.6 14.8 10.4 13.4 5.4C18.6 4.2 23 7 24 12.2Z" fill={c.leaf} />
      <Path d="M24 12.2C28.4 12.6 33.2 10.4 34.6 5.4C29.4 4.2 25 7 24 12.2Z" fill={c.leaf} />
      <Ellipse cx={24} cy={30} rx={18.6} ry={14.6} fill={c.body} />
      <SmileEyes left={16.6} right={31.4} y={28.6} ink={c.ink} />
      <Smile x={24} y={32.6} ink={c.ink} />
      <Cheeks left={10.8} right={37.2} y={33.6} color={c.blush} />
    </>
  )
}

function Star({ c }: Pal) {
  return (
    <>
      <Path
        d="M24 9.4L29.5 18L39.4 20.6L33 28.5L33.6 38.7L24 35L14.4 38.7L15 28.5L8.6 20.6L18.5 18Z"
        fill={c.body}
        stroke={c.body}
        strokeWidth={8.4}
        strokeLinejoin="round"
      />
      <Eyes left={19.2} right={28.8} y={24.4} r={2.6} ink={c.ink} />
      <Smile x={24} y={28.2} half={2.4} ink={c.ink} />
      <Cheeks left={14.6} right={33.4} y={28.6} color={c.blush} />
    </>
  )
}

function Spirit({ c }: Pal) {
  return (
    <>
      <Path
        d="M26.4 3.6C25.2 10.6 41.4 19.4 41.4 30.2C41.4 38.6 33.8 44.2 24 44.2C14.2 44.2 6.6 38.6 6.6 30.2C6.6 19.6 21.4 13.6 22.6 5.4C22.9 3.2 26 2.4 26.4 3.6Z"
        fill={c.body}
      />
      <Eyes left={17.2} right={30.8} y={29.4} ink={c.ink} />
      <Smile x={24} y={33.2} ink={c.ink} />
      <Cheeks left={11.6} right={36.4} y={34.4} color={c.blush} />
    </>
  )
}

function Robo({ c }: Pal) {
  return (
    <>
      <Path d="M24 13V7.4" stroke={c.body} strokeWidth={2.6} strokeLinecap="round" />
      <Circle cx={24} cy={5.4} r={3.4} fill={c.gold} />
      <Rect x={2.4} y={23} width={6} height={10.4} rx={3} fill={c.body} />
      <Rect x={39.6} y={23} width={6} height={10.4} rx={3} fill={c.body} />
      <Rect x={5.6} y={11.6} width={36.8} height={32.6} rx={13.4} fill={c.body} />
      <Rect x={10.4} y={18.4} width={27.2} height={14.6} rx={7.3} fill={c.light} />
      <Eyes left={18} right={30} y={25.7} r={3} ink={c.inkOnLight} />
      <Smile x={24} y={37} half={2.6} ink={c.ink} />
    </>
  )
}

function Crown({ c }: Pal) {
  return (
    <>
      <Path
        d="M14.6 18.6L13 7.6L19.6 12L24 5.2L28.4 12L35 7.6L33.4 18.6Z"
        fill={c.gold}
        stroke={c.gold}
        strokeWidth={1.8}
        strokeLinejoin="round"
      />
      <Ellipse cx={24} cy={30.6} rx={18.8} ry={13.8} fill={c.body} />
      <Eyes left={17} right={31} y={29.2} ink={c.ink} />
      <Smile x={24} y={32.6} half={3.2} ink={c.ink} />
      <Cheeks left={11} right={37} y={34} color={c.blush} />
    </>
  )
}

function Penguin({ c }: Pal) {
  return (
    <>
      <Path
        d="M24 4.6C34.6 4.6 42 13.8 42 26.8C42 37.4 34.6 44.2 24 44.2C13.4 44.2 6 37.4 6 26.8C6 13.8 13.4 4.6 24 4.6Z"
        fill={c.body}
      />
      <Path
        d="M24 17.4C26.6 14.2 31.4 13.8 34.4 17C37.8 20.6 37.6 29.4 34.6 34.4C32.2 38.6 28.2 40.2 24 40.2C19.8 40.2 15.8 38.6 13.4 34.4C10.4 29.4 10.2 20.6 13.6 17C16.6 13.8 21.4 14.2 24 17.4Z"
        fill={c.light}
      />
      <Eyes left={18.4} right={29.6} y={24.8} r={2.8} ink={c.inkOnLight} />
      <Ellipse cx={24} cy={29.6} rx={3} ry={2} fill={c.beak} />
      <Cheeks left={15.4} right={32.6} y={30.4} color={c.rosy} />
    </>
  )
}

export function PodPalShape({ motif, colors }: { motif: PodPalMotif; colors: PodPalColors }) {
  switch (motif) {
    case 'cat':
      return <Cat c={colors} />
    case 'bear':
      return <Bear c={colors} />
    case 'bunny':
      return <Bunny c={colors} />
    case 'bird':
      return <Bird c={colors} />
    case 'fox':
      return <Fox c={colors} />
    case 'owl':
      return <Owl c={colors} />
    case 'sprout':
      return <Sprout c={colors} />
    case 'star':
      return <Star c={colors} />
    case 'spirit':
      return <Spirit c={colors} />
    case 'robo':
      return <Robo c={colors} />
    case 'crown':
      return <Crown c={colors} />
    case 'penguin':
      return <Penguin c={colors} />
  }
}
