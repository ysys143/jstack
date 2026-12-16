// Run with: claude plugin test hosts/claude/mods/spinner-cat
import { describe, expect, test, type Engine } from 'claude-code/testing'
import type { On } from 'claude-code'
import { CONFIG, switchedOn } from '../hooks/spinner-cat.tsx'
import { catFrame, IDLE, IDLE_BEATS, pickMode, STEPS_PER_BEAT } from '../hooks/cat.tsx'

/** What a frame can get wrong; the names of the faults found. */
export function problems(frame: string[]): string[] {
  const out: string[] = []
  if (frame.length !== 5 || !frame.every(row => row.length === 18)) out.push('size')
  // A dot or a comma read as a spot on the fur.
  if (/[.,!?:;]/.test(frame.join(''))) out.push('dot')
  const heads = frame.flatMap((row, i) => [...row.matchAll(/\{=...=\}/g)].map(m => [i, m.index ?? -1] as const))
  if (heads.length !== 1) return [...out, 'head']
  const [row, col] = heads[0] ?? [0, 0]
  const above = (frame[row - 1] ?? '').slice(col + 1, col + 6)
  const below = (frame[row + 1] ?? '').slice(col + 1, col + 6)
  // Ears sit right over the head, or right under it while the cat lies on its back.
  if (!/^[/|][\\|].[/|][\\|]$/.test(above) && !/^\\\/.\\\/$/.test(below)) out.push('ears')
  return out
}
const headAt = (frame: string[]): [number, number] => {
  for (const [i, row] of frame.entries()) if (row.includes('{=')) return [i, row.indexOf('{=')]
  return [-1, -1]
}

describe('the switch', () => {
  test('only spinnerCat set to true turns the cat on', () => {
    expect(switchedOn('{"spinnerCat": true, "language": "ko"}')).toBe(true)
    for (const text of ['{}', '{"spinnerCat": "true"}', '{"spinnerCat": 1}', '{"spinnerCat": false}', 'not json', '[true]', 'null', undefined])
      expect(switchedOn(text)).toBe(false)
  })
  test('it lives in the dashboard display config under the home folder', () => {
    expect(CONFIG).toBe('.claude/claude-dashboard.local.json')
  })
})

describe('the frames', () => {
  test('every frame of every mode is whole, dotless, and keeps its ears on its head', () => {
    const found: string[] = []
    for (const mode of ['run', 'fast', 'idle'] as const) {
      const steps = mode === 'idle' ? IDLE.length * IDLE_BEATS * STEPS_PER_BEAT * 2 : 64
      for (let step = 0; step < steps; step++) {
        const p = problems(catFrame(step, mode))
        if (p.length) found.push(`${mode} ${step}: ${p.join(', ')}`)
      }
    }
    expect(found).toEqual([])
  })
  test('the head moves at most one row and two columns from one frame to the next', () => {
    const jumps: string[] = []
    for (const mode of ['run', 'fast', 'idle'] as const) {
      const steps = mode === 'idle' ? IDLE.length * IDLE_BEATS * STEPS_PER_BEAT * 2 : 64
      let previous = headAt(catFrame(0, mode))
      for (let step = 1; step < steps; step++) {
        const here = headAt(catFrame(step, mode))
        // A new idle pose may start anywhere; inside one, and while running, the cat moves smoothly.
        const newPose = mode === 'idle' && step % (IDLE_BEATS * STEPS_PER_BEAT) === 0
        if (!newPose && (Math.abs(here[0] - previous[0]) > 1 || Math.abs(here[1] - previous[1]) > 2)) jumps.push(`${mode} ${step}`)
        previous = here
      }
    }
    expect(jumps).toEqual([])
  })
  test('the checks catch ears moved off the head and a dot in the fur', () => {
    const good = catFrame(0, 'run')
    expect(problems(good)).toEqual([])
    expect(problems(good.map((row, i) => (i === 0 ? ` ${row}`.slice(0, 18) : row)))).toEqual(['ears'])
    expect(problems(good.map((row, i) => (i === 3 ? row.replace('~', '.') : row)))).toEqual(['dot'])
  })
  test('idle poses differ from one another and the cat runs with short legs', () => {
    const firsts = IDLE.map(pose => pose(5).join('\n'))
    expect(new Set(firsts).size).toBe(IDLE.length)
    // Legs are stubs under the belly, never the tall strokes of the first drawing.
    for (let step = 0; step < 8; step++) expect(/[/\\|]/.test(catFrame(step, 'run')[4] ?? '')).toBe(false)
  })
})

describe('the mode', () => {
  test('the cat runs while text streams and rests while a request or a tool runs', () => {
    expect(pickMode('responding', 0)).toBe('run')
    expect(pickMode('thinking', 0)).toBe('run')
    expect(pickMode('tool-input', 80)).toBe('fast')
    expect(pickMode('tool-use', 80)).toBe('idle')
    expect(pickMode('requesting', 0)).toBe('idle')
    expect(pickMode(undefined, 0)).toBe('idle')
  })
})

const HOME = '/home/me'
const SPINNER = { word: 'Pondering', message: null, suffix: '…', mode: 'responding' as const }

function fakeEngine(on: On, config: string | undefined) {
  on('env.get', (_$, e) => ({ value: e.name === 'HOME' ? HOME : undefined }))
  on('fs.read', async (_$, e) =>
    (e as { path: string }).path === `${HOME}/${CONFIG}` && config !== undefined ? { value: config } : { deny: 'ENOENT' },
  ) as never
  on('ui.invalidate', () => ({ value: undefined }))
}

// The harness loads this plugin's module itself; a test only stands in for the engine beneath it.
async function spinnerDrawsCat($: Engine, on: On, config: string | undefined) {
  fakeEngine(on, config)
  const ui = await $.ui.mount({ plugin: 'spinner-cat', surface: 'terminal', component: 'Spinner', props: SPINNER })
  const drawn = (await ui.find({ key: 'spinner-cat' })) !== undefined
  await ui.unmount()
  return drawn
}

describe('the spinner', () => {
  test('draws the cat beside the spinner while the switch is on', async ($, on) => {
    expect(await spinnerDrawsCat($, on, '{"spinnerCat": true}')).toBe(true)
  })
  test('leaves the spinner alone while the switch is off', async ($, on) => {
    expect(await spinnerDrawsCat($, on, '{"spinnerCat": false}')).toBe(false)
  })
  test('leaves the spinner alone when there is no dashboard config', async ($, on) => {
    expect(await spinnerDrawsCat($, on, undefined)).toBe(false)
  })
})
