# spinner-cat

An ASCII cat beside Claude Code's working spinner.

```
          /\^/\   Pondering…
~'~~ '~ "{=owo=}
  "          `
   ~ "` ^~ ~
  '          '
```

- While the model streams text, the cat runs: it stretches out, lands, squashes low and springs
  off again, faster as more text streams. Above about 40 tokens a second it shows `>w<`, a
  heart and speed lines.
- While a request or a tool runs, it rests, changing pose every six seconds: it loafs with
  z's floating up, stretches into a play bow and yawns, grooms a raised paw, crouches and
  pounces, or rolls onto its back.

## Turning it on and off

It is off until `~/.claude/claude-dashboard.local.json`, the display config of the jstack
dashboard, holds `"spinnerCat": true`. Ask the agent "turn on the spinner cat" (고양이 스피너
켜줘) and the `dashboard` skill sets it, keeping every other key; "turn off the spinner cat"
sets it back. Editing the file by hand works the same way. The mod reads the switch each time
the spinner is drawn, so a change shows the next time it is drawn, with no restart. The
statusline does not need to be installed.

## Where it draws

Only in the Claude Code terminal: the desktop app, VS Code and the mobile apps draw the spinner
as it is. It stops while the terminal window is unfocused or motion is reduced. Codex and
Antigravity CLI have no mods, so it has no counterpart there.

It reads only the one config file and the `HOME` (or `USERPROFILE`) variable; it writes
nothing, calls no network and starts no process.

Run its tests with `claude plugin test hosts/claude/mods/spinner-cat`; the tests that need no
engine harness also run under Node in jstack's CI.
