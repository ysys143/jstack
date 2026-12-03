---
name: skill-creator
description: "Create or optimize a shared jstack skill for Antigravity CLI. Triggers: 스킬 만들기, 스킬 최적화."
---

# Author a jstack skill

Work from the canonical source and catalog. Read the source layout and package contract described in `payload/skills/author/SKILL.md` and its references. Add a native override under `hosts/agy/skills/` when host-specific tools or paths require separate instructions. The build selects overrides and generates the three hosts' entries; published entries and installed files are build outputs.

Keep every AGY entry's generated Markdown body within 24,000 UTF-8 bytes. Keep descriptions short because the AGY listing budget is shared with other customization. Check the manifest, body selection, references, and installed payload from a disposable package. Use native discovery and directly observe explicit versus automatic invocation before making an invocation claim. For an installed user's own skill, preserve the user's scope and existing project files.
