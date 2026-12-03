---
name: dashboard
description: "Configure the Antigravity CLI status line and read AGY account quota. Triggers: 상태줄, 토큰 사용량."
---

# Dashboard for Antigravity CLI

Run the installed `scripts/install-statusline.mjs agy status` first. For an empty or owned statusLine, use `agy install` to install the shim or `agy repair` to refresh it. These are subcommands of the script. Pass `--agy-dir DIR` for the active alternate profile. Inspect the result before claiming that the active terminal is rendering it.

The native `/statusline` command controls whether AGY displays the script. Preserve a user-owned command and request explicit authorization before using `agy install --replace`. The installer backs up the original settings and preserves enabled, stack_with_default, and padding. Resolve the shim from the same profile when verifying a repair.

The default shows model, current context and version, then Gemini and the shared Claude/GPT bucket at 5h and 7d. The display derives from AGY stdin quota. A missing bucket is `--`, and the renderer shows no timestamp for an unknown reset. AGY quota is distinct from the standalone Claude Code quota.

For a one-off account query use `agy usage --json`. For the installed dashboard's multi-host report, use its owned shim with `--check-usage`, forwarding `--json` where requested. See the installed `payload/commands/dashboard-alias.md` for the optional `check-ai` shell function.

AGY cost and transcript-derived widgets have no verified native data source in this release candidate. Repository/workspace discovery remains owned by `workspace`; this skill changes only the selected profile's dashboard configuration.
