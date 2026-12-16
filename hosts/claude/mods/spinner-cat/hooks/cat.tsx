/**
 * The cat itself: a surface module the Spinner hook in spinner-cat.tsx mounts as a Client. It keeps
 * its own clock and draws one frame on a 5 x 18 grid, from the turn's mode and the streamed tokens.
 * The art is jstack's own; the frame clock and the token-rate speed follow taxi-horse (MIT, see NOTICE).
 */
import type { ClientSurface } from 'claude-code'

const WIDTH = 18
const ROWS = 5
const TICK_MS = 50

// A drawing is a list of marks placed on a 5 x 18 grid. A pose may move the whole cat:
// dx to the right, dy down. Moving down one row is how the cat crouches, lands and lies down;
// the bottom row then falls off and the legs disappear under the body.
type Mark = readonly [row: number, col: number, text: string]

// Spaces in a mark leave what is underneath; anything off the grid is cut.
export const render = (marks: readonly Mark[], dx = 0, dy = 0): string[] => {
  const grid = Array.from({ length: ROWS }, () => Array<string>(WIDTH).fill(' '))
  for (const [row, col, text] of marks) {
    const line = grid[row + dy]
    if (!line) continue
    ;[...text].forEach((ch, i) => {
      const x = col + dx + i
      if (ch !== ' ' && x >= 0 && x < WIDTH) line[x] = ch
    })
  }
  return grid.map((line) => line.join(''))
}

const at = <T,>(list: readonly T[], i: number): T => list[((i % list.length) + list.length) % list.length] as T

// Fur is a broken run of strokes with gaps; the offset makes the coat ripple from frame to frame.
// No dots or commas anywhere, so nothing reads as a spot.
const STROKES = ['~', ' ', "'", '~', ' ', '"', '`', ' ', '^', '~', ' ']
const fur = (length: number, offset: number): string =>
  Array.from({ length }, (_, i) => at(STROKES, i + offset)).join('')

const head = (face: string): string => `{=${face}=}`
const EARS = String.raw`/\^/\ `.trim()
const EARS_PERKED = String.raw`/\"/\ `.trim()
const EARS_TWITCH = [String.raw`/\^/| `.trim(), String.raw`|\^/\ `.trim()]
const EARS_UPSIDE_DOWN = String.raw`\/v\/ `.trim()

// Tails hang off the back at column 2.
const TAILS = {
  up: [[0, 0, "~'"], [1, 2, '\\']],
  level: [[1, 0, "~'~"]],
  down: [[1, 2, '/'], [2, 0, "'~"]],
} as const satisfies Record<string, readonly Mark[]>
type Tail = keyof typeof TAILS

// Legs are short stubs right under the belly: ' one leg, " a pair together, ^ a pair apart.
type Stance = {
  face: string
  ears?: string
  head?: number // column of the head; 9 standing long, 8 when the body is bunched up
  tail?: Tail
  legs?: readonly Mark[]
  fur?: number
  extra?: readonly Mark[]
}
const stance = ({ face, ears = EARS, head: h = 9, tail = 'up', legs = [], fur: f = 0, extra = [] }: Stance): Mark[] => {
  const side = fur(2, f + 5)
  return [
    ...TAILS[tail],
    [0, h + 1, ears],
    [1, 3, fur(h - 3, f)],
    [1, h, head(face)],
    [2, 2, side.charAt(0)],
    [2, h + 4, side.charAt(1)],
    [3, 3, fur(h + 1, f + 3)],
    ...legs,
    ...extra,
  ]
}

// Running: eight poses per stride. The body stretches long, lands, squashes low with the legs
// folded under, bunches up and springs off again.
const GAIT: readonly { head: number; tail: Tail; legs: readonly Mark[]; dy: number }[] = [
  { head: 9, tail: 'level', legs: [[4, 2, "'"], [4, 13, "'"]], dy: 0 }, // stretched out
  { head: 9, tail: 'level', legs: [[4, 3, '"'], [4, 12, '"']], dy: 0 },
  { head: 9, tail: 'up', legs: [[4, 4, '^'], [4, 11, '^']], dy: 0 }, // landing
  { head: 8, tail: 'up', legs: [], dy: 1 }, // squashed low
  { head: 8, tail: 'up', legs: [], dy: 1 },
  { head: 8, tail: 'down', legs: [[4, 5, '"'], [4, 10, '"']], dy: 0 }, // bunched, pushing off
  { head: 9, tail: 'down', legs: [[4, 4, '^'], [4, 11, '^']], dy: 0 },
  { head: 9, tail: 'level', legs: [[4, 3, "'"], [4, 12, "'"]], dy: 0 },
]

const runFrame = (step: number, fast: boolean): string[] => {
  const pose = step % GAIT.length
  const g = at(GAIT, pose)
  const mood = step % 16
  const face = fast ? '>w<' : mood === 7 ? '-w-' : mood === 9 ? 'oWo' : mood === 14 ? '^p^' : mood >= 12 ? '^w^' : 'owo'
  const ears = mood === 3 ? at(EARS_TWITCH, 0) : mood === 10 ? at(EARS_TWITCH, 1) : EARS
  // Fast: speed lines behind the cat and a heart over its head.
  const extra: Mark[] = fast ? [[3, 0, pose % 2 ? '=-' : '-='], ...(pose < 3 ? [[0, g.head + 7, '<3'] as const] : [])] : []
  return render(stance({ face, ears, head: g.head, tail: g.tail, legs: g.legs, fur: step, extra }), 0, g.dy)
}

// Idle poses, used while no tokens stream. Each is a short script of beats.

// Loaf: paws tucked in, tail wrapped round the front, breathing slowly while z's float up.
const loaf = (b: number): string[] => {
  const wide = b % 4 < 2 ? 1 : 0
  const peek = b % 12 === 9
  const side = fur(2, b + 5)
  const zs: Mark[][] = [[], [[0, 16, 'z']], [[0, 16, 'z'], [-1, 17, 'Z']], [[-1, 17, 'Z']]]
  return render(
    [
      [0, 10, peek ? at(EARS_TWITCH, 0) : EARS],
      [1, 3, fur(6, b)],
      [1, 9, head(peek ? 'owo' : b % 3 === 0 ? 'uwu' : '-w-')],
      [2, 2 - wide, side.charAt(0)],
      [2, 13 + wide, side.charAt(1)],
      [3, 3 - wide, fur(10 + 2 * wide, b + 3)],
      [3, 14 + wide, b % 2 ? "~'" : "'~"],
      ...at(zs, b),
    ],
    0,
    1,
  )
}

// Grooming: sitting, a front paw goes up to the face, the head bobs while the tongue works.
const groom = (b: number): string[] => {
  const phase = b % 6
  const licking = phase >= 2 && phase <= 4
  const h = licking && phase === 3 ? 10 : 9
  const face = licking ? (phase === 3 ? '^p^' : '-p-') : phase === 5 ? '^w^' : 'owo'
  const paw: Mark = phase === 0 ? [4, 12, "'"] : licking ? [1, h + 7, ')'] : [2, 15, '/']
  return render(
    stance({ face, head: h, tail: 'down', fur: b, legs: [[4, 3, '~~'], [4, 11, "'"], paw], extra: [[4, 5, b % 2 ? "~'" : "'~"]] }),
  )
}

// Stretching: a long reach, a play bow with the hips up and a big yawn, then a full-body shake.
const stretch = (b: number): string[] => {
  const standing: Mark[] = [[4, 4, '"'], [4, 11, '"']]
  if (b < 2) return render(stance({ face: 'owo', legs: standing, fur: b }))
  if (b === 2) return render(stance({ face: 'owo', legs: [[4, 4, '"'], [4, 11, '\\_']], fur: b }))
  if (b === 3) return render(stance({ face: '-o-', legs: [[4, 4, '"'], [4, 11, '\\__']], fur: b }))
  if (b < 10) {
    const face = at(['-o-', 'OoO', 'OoO', 'OoO', '-w-', '-w-'], b - 4)
    return render([
      [0, 0, b % 2 ? "~'" : "'~"], // tail up behind the raised hips
      [0, 2, fur(4, b)],
      [1, 3, fur(6, b + 4)],
      [1, 10, EARS], // the head is one row lower than standing
      [2, 2, fur(1, b + 2)],
      [2, 9, head(face)],
      [3, 3, fur(6, b + 3)],
      [4, 3, '"'],
      [4, 9, b % 2 ? '\\____' : String.raw`\___' `.trimEnd()], // front legs flat on the floor, kneading
    ])
  }
  if (b < 12) return render(stance({ face: '^w^', legs: standing, fur: b }))
  if (b < 16) {
    // Shake: the whole cat jitters and loose fur flies off.
    const flying: Mark[] = [[0, 16, b % 2 ? "'" : '~'], [2, 15, b % 2 ? '~' : '`'], [3, 0, b % 2 ? '`' : "'"]]
    return render(stance({ face: '>w<', legs: standing, tail: b % 2 ? 'level' : 'up', fur: b * 5, extra: flying }), b % 2)
  }
  return render(stance({ face: '^w^', legs: standing, fur: b, extra: [[0, 16, '<3']] }))
}

// Pouncing: notices something, crouches with the tail twitching, springs, lands, walks back.
const pounce = (b: number): string[] => {
  const standing: Mark[] = [[4, 4, '"'], [4, 11, '"']]
  if (b < 2) return render(stance({ face: 'OwO', ears: EARS_PERKED, legs: standing, fur: b }))
  if (b < 8) {
    const tail = at<Tail>(['up', 'level', 'down', 'level'], b)
    return render(stance({ face: 'OwO', ears: EARS_PERKED, tail, fur: b }), 0, 1)
  }
  if (b === 8) return render(stance({ face: '>w<', tail: 'level', legs: [[4, 2, "'"], [4, 13, "'"]], fur: b }), 1)
  if (b < 11) return render(stance({ face: '>w<', tail: 'level', fur: b, extra: [[2, 0, '='], [3, 0, '-']] }), 2)
  if (b === 11) return render(stance({ face: '^w^', head: 8, fur: b }), 2, 1)
  if (b < 15) return render(stance({ face: '^w^', legs: standing, tail: b % 2 ? 'up' : 'level', fur: b }), 2)
  const walk = at(GAIT, b * 2)
  return render(stance({ face: 'owo', legs: walk.legs.length ? walk.legs : standing, fur: b }), 17 - b > 2 ? 2 : 17 - b)
}

// Rolling over: lies down, rolls onto its back and waves its paws, rocking side to side.
const roll = (b: number): string[] => {
  if (b < 2 || b >= 16) return loaf(b)
  const paw = (k: number) => at(['"', "'", '^'], b + k)
  const face = at(['^w^', 'owo', 'uwu', '^w^'], Math.floor(b / 3))
  return render(
    [
      [0, 3, paw(0)],
      [0, 6, paw(1)],
      [0, 10, paw(2)],
      [0, 14, paw(0)],
      [1, 3, fur(6, b)],
      [1, 9, head(face)],
      [2, 2, fur(1, b + 5)],
      [2, 10, EARS_UPSIDE_DOWN],
      [3, 3, fur(7, b + 3)],
      [3, 0, b % 2 ? "~'" : "'~"],
    ],
    b % 4 < 2 ? 0 : 1,
  )
}

export type Mode = 'run' | 'fast' | 'idle'
export const IDLE = [loaf, stretch, groom, pounce, roll] as const
export const IDLE_BEATS = 18
export const STEPS_PER_BEAT = 3

export const catFrame = (step: number, mode: Mode): string[] => {
  if (mode !== 'idle') return runFrame(step, mode === 'fast')
  const beat = Math.floor(step / STEPS_PER_BEAT)
  return at(IDLE, Math.floor(beat / IDLE_BEATS))(beat % IDLE_BEATS)
}

/** Spinner modes in which the model is streaming text; in the others (a request, a tool) the cat rests. */
const STREAMING = new Set(['responding', 'thinking', 'tool-input'])

/** Which way the cat moves: idle while nothing streams, running while text streams, fast above 40 tokens a second. */
export const pickMode = (spinnerMode: string | undefined, tokensPerSecond: number): Mode =>
  !STREAMING.has(spinnerMode ?? '') ? 'idle' : tokensPerSecond > 40 ? 'fast' : 'run'

type Props = { tokens?: number; mode?: string }
type State = { step: number; phase: number; seen: number; rate: number }

let latest = 0

export default function Cat(props: Props, surface: ClientSurface<State>) {
  const { Box, Text } = surface.elements
  latest = props.tokens ?? 0
  if (surface.state === undefined) {
    surface.setState({ step: 0, phase: 0, seen: latest, rate: 0 })
    surface.every(TICK_MS, () => {
      const s = surface.state
      if (!s || !surface.isWindowFocused || surface.isMotionReduced) return
      // Smoothed tokens per second; 9 steps a second at rest, 28 at most.
      const rate = s.rate * 0.95 + (Math.max(0, latest - s.seen) / (TICK_MS / 1000)) * 0.05
      const phase = s.phase + (Math.min(28, 9 + rate / 5) * TICK_MS) / 1000
      const steps = Math.floor(phase)
      surface.setState({ step: s.step + steps, phase: phase - steps, seen: latest, rate })
    })
  }
  const s = surface.state
  return (
    <Box marginRight={2} flexDirection="column">
      {catFrame(s?.step ?? 0, pickMode(props.mode, s?.rate ?? 0)).map((line, i) => (
        <Text key={String(i)} color="yellow">
          {line}
        </Text>
      ))}
    </Box>
  )
}
