---
name: runtime-adaptation
description: "Inspect capability and delivery boundaries in Antigravity CLI."
---

# Runtime adaptation in Antigravity CLI

Probe capabilities at the point of use and keep installation, discovery, authorization, and actual execution separate. Use the common verification model in `payload/skills/bridge/SKILL.md`. The Antigravity package is the shared jstack bundle; `.antigravity-plugin/plugin.json` names the native skills and root `hooks.json` registers AGY hooks.

Use `agy plugin validate --json` and host readback in an isolated profile to verify delivery. An enabled registry row does not prove a skill was selected or a hook blocked a tool. Report unavailable transport or missing runtime evidence explicitly. Preserve the scope of the requested action and the user's unrelated plugin and session state.
