/**
 * spinner-cat: an ASCII cat drawn beside the spinner while a turn runs.
 *
 * Off by default. The cat is drawn only while `~/.claude/claude-dashboard.local.json`, the display
 * config the jstack dashboard keeps, holds `"spinnerCat": true`. The switch is read each time the
 * spinner is drawn, so turning it on or off shows at the spinner's next redraw, with no restart. It
 * draws on the terminal surface alone.
 *
 * The module shares one plugin with the other mods jstack loads, and Claude Code refuses an event
 * that one plugin registers twice without a matcher, so it hooks only `turn.step` and the
 * `Spinner` render, which no other jstack mod hooks that way.
 *
 * The token counting and the Client-module drawing follow taxi-horse (MIT); see NOTICE.
 */
import type { EngineInterface, Register } from 'claude-code'

/** The dashboard's display config, under the home folder; the statusline reads it from there too. */
export const CONFIG = '.claude/claude-dashboard.local.json'

/** Whether a config file's text turns the cat on: a JSON object whose spinnerCat is exactly true. */
export const switchedOn = (text: unknown): boolean => {
  if (typeof text !== 'string') return false
  try {
    const value: unknown = JSON.parse(text)
    return typeof value === 'object' && value !== null && (value as { spinnerCat?: unknown }).spinnerCat === true
  } catch {
    return false
  }
}

// Streamed characters stand in for tokens, four to a token; they only set how fast the cat runs.
const CHARS_PER_TOKEN = 4
const COUNT_EVERY_CHARS = 40
// The spinner's own props do not change as text streams, so a redraw is asked for, at most this often.
const REDRAW_MS = 250

let enabled = false
let tokens = 0
let lastRedraw = 0

/** Reads the switch. The spinner is drawn a few times a turn, and at most four times a second while the cat runs. */
async function refresh($: EngineInterface): Promise<void> {
  const home = (await $.env.get('HOME')) ?? (await $.env.get('USERPROFILE'))
  const text = home ? await $.fs.read(`${home}/${CONFIG}`).catch(() => undefined) : undefined
  enabled = switchedOn(text)
}

export const register: Register = on => {
  on('turn.step', async function* ($, e, next) {
    const stream = next(e)
    let pending = 0
    for await (const chunk of stream) {
      if (enabled) {
        if (chunk.kind === 'text' || chunk.kind === 'thinking') pending += chunk.text.length
        else if (chunk.kind === 'input') pending += chunk.json.length
        if (pending >= COUNT_EVERY_CHARS) {
          tokens += pending / CHARS_PER_TOKEN
          pending = 0
          const now = Date.now()
          if (now - lastRedraw >= REDRAW_MS) {
            lastRedraw = now
            $.ui.invalidate('ui.render')
          }
        }
      }
      yield chunk
    }
    return await stream.result
  })

  on('ui.render', { component: 'Spinner' }, async ($, e, next) => {
    const line = await next(e)
    if (e.surface !== 'terminal') return line
    await refresh($).catch(() => {
      enabled = false
    })
    if (!enabled) return line
    const { Box, Client } = $.ui.resolve(e)
    return (
      <Box flexDirection="row">
        <Client key="spinner-cat" module="./cat.tsx" props={{ tokens, mode: e.props.mode }} />
        {line}
      </Box>
    )
  })
}
