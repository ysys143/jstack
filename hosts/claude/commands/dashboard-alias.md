---
argument-hint: ""
allowed-tools: Bash(node:*), Bash(cat:*), Bash(grep:*), Bash(uname:*), Bash(powershell*), Read
---

# /dashboard-alias — add the check-ai shell function

Add `check-ai` to the user's shell profile when requested. It looks for the owned Claude status line and falls back to the native AGY settings in the current home. That shim
resolves the actual installed package at each call, so the function contains no
marketplace name, plugin ID, cache version, or host-specific installation path.

The function requires an installed dashboard status line. If one is not configured,
configure it with the installed `dashboard` skill first. Preserve any existing `check-ai` function unless
the user asks to replace it.

## Shared resolver

Both shell variants below run this same Node program. It reads the selected
`CLAUDE_CONFIG_DIR` (or the current user's default Claude directory), accepts
a configured Claude shim or the AGY dashboard shim, verifies its ownership marker,
and delegates usage mode to it. A user-owned
status line or an unreadable config fails with a diagnostic; it is never executed.

```javascript
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const cp = require("node:child_process");
const cfg = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude");
const agy = path.join(os.homedir(), ".gemini", "antigravity-cli");
function readCommand(dir) {
  try { return JSON.parse(fs.readFileSync(path.join(dir, "settings.json"), "utf8")).statusLine?.command || ""; }
  catch { return ""; }
}
function owned(file) {
  try { return fs.readFileSync(file, "utf8").includes("JSTACK-DASHBOARD-SHIM"); }
  catch { return false; }
}
const claudeShim = /^node\s+("[^"\n]+")$/.exec(readCommand(cfg))?.[1];
const agyShim = path.join(agy, "jstack-dashboard", "statusline.mjs");
const quote = String.fromCharCode(39);
const safeAgyCommand = process.platform === "win32"
  ? "node \"" + agyShim + "\""
  : "node " + quote + agyShim.split(quote).join(quote + "\"" + quote + "\"" + quote) + quote;
let shim = null;
if (claudeShim) {
  try {
    const file = JSON.parse(claudeShim);
    if (path.basename(file) === "statusline.mjs" && owned(file)) shim = file;
  } catch {}
}
if (!shim && readCommand(agy) === safeAgyCommand && owned(agyShim)) shim = agyShim;
if (!shim) { console.error("No owned jstack dashboard status line in " + cfg + " or " + agy); process.exit(1); }
const result = cp.spawnSync(process.execPath, [shim, "--check-usage", ...process.argv.slice(1)], { stdio: "inherit", env: process.env, windowsHide: true });
process.exit(result.status ?? 1);
```

## Bash or zsh

Check the current shell and whether a function already exists. Append the
following to `~/.bashrc` or `~/.zshrc` only after choosing the correct file. The
Node body is the shared resolver above, copied byte for byte inside the quotes.

```bash
check-ai() {
  node -e '
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const cp = require("node:child_process");
const cfg = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude");
const agy = path.join(os.homedir(), ".gemini", "antigravity-cli");
function readCommand(dir) {
  try { return JSON.parse(fs.readFileSync(path.join(dir, "settings.json"), "utf8")).statusLine?.command || ""; }
  catch { return ""; }
}
function owned(file) {
  try { return fs.readFileSync(file, "utf8").includes("JSTACK-DASHBOARD-SHIM"); }
  catch { return false; }
}
const claudeShim = /^node\s+("[^"\n]+")$/.exec(readCommand(cfg))?.[1];
const agyShim = path.join(agy, "jstack-dashboard", "statusline.mjs");
const quote = String.fromCharCode(39);
const safeAgyCommand = process.platform === "win32"
  ? "node \"" + agyShim + "\""
  : "node " + quote + agyShim.split(quote).join(quote + "\"" + quote + "\"" + quote) + quote;
let shim = null;
if (claudeShim) {
  try {
    const file = JSON.parse(claudeShim);
    if (path.basename(file) === "statusline.mjs" && owned(file)) shim = file;
  } catch {}
}
if (!shim && readCommand(agy) === safeAgyCommand && owned(agyShim)) shim = agyShim;
if (!shim) { console.error("No owned jstack dashboard status line in " + cfg + " or " + agy); process.exit(1); }
const result = cp.spawnSync(process.execPath, [shim, "--check-usage", ...process.argv.slice(1)], { stdio: "inherit", env: process.env, windowsHide: true });
process.exit(result.status ?? 1);
' -- "$@"
}
```

## PowerShell

Add the following function to the selected PowerShell profile. The program
inside the single-quoted here-string is the shared resolver above. The here-string
ends before the function's closing brace.

```powershell
function check-ai {
  $program = @'
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const cp = require("node:child_process");
const cfg = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude");
const agy = path.join(os.homedir(), ".gemini", "antigravity-cli");
function readCommand(dir) {
  try { return JSON.parse(fs.readFileSync(path.join(dir, "settings.json"), "utf8")).statusLine?.command || ""; }
  catch { return ""; }
}
function owned(file) {
  try { return fs.readFileSync(file, "utf8").includes("JSTACK-DASHBOARD-SHIM"); }
  catch { return false; }
}
const claudeShim = /^node\s+("[^"\n]+")$/.exec(readCommand(cfg))?.[1];
const agyShim = path.join(agy, "jstack-dashboard", "statusline.mjs");
const quote = String.fromCharCode(39);
const safeAgyCommand = process.platform === "win32"
  ? "node \"" + agyShim + "\""
  : "node " + quote + agyShim.split(quote).join(quote + "\"" + quote + "\"" + quote) + quote;
let shim = null;
if (claudeShim) {
  try {
    const file = JSON.parse(claudeShim);
    if (path.basename(file) === "statusline.mjs" && owned(file)) shim = file;
  } catch {}
}
if (!shim && readCommand(agy) === safeAgyCommand && owned(agyShim)) shim = agyShim;
if (!shim) { console.error("No owned jstack dashboard status line in " + cfg + " or " + agy); process.exit(1); }
const result = cp.spawnSync(process.execPath, [shim, "--check-usage", ...process.argv.slice(1)], { stdio: "inherit", env: process.env, windowsHide: true });
process.exit(result.status ?? 1);
'@
  node -e $program -- @args
}
```

After adding the function, load the profile in a new shell and run `check-ai`
and `check-ai --json`. If the dashboard installation changes, no profile edit is
needed: the installed shim resolves the current package each time.
