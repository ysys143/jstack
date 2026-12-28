# Prose diagnostics without an LLM

These checks reuse the ANCHORED rules of the taxonomies. They do not run in direct mode unless the
request or the project asks for them.

## What style rules see

Front matter, fenced and indented code, inline code, block quotes, HTML comments, URLs and quoted
text are excluded from style rules. Headings, lists and table rows are checked. Excluded does not
mean free to change: `content_contract.js` reports changes to code, URLs, numbers with their sign
and unit, CLI flags, identifiers, quotations and English or Korean negation.

## Commands

```
node ${JSTACK_PLUGIN_ROOT}/skills/humanize/scripts/prose_lint.js [--profile NAME] [--fail-on S1|S2|S3|never] FILE...
node ${JSTACK_PLUGIN_ROOT}/skills/humanize/scripts/prose_lint.js --brief [--lang en|ko]
node ${JSTACK_PLUGIN_ROOT}/skills/humanize/scripts/revision_diff.js --before FILE --after FILE [--detection 02_detection.json]
```

- `prose_lint` picks the Korean or English taxonomy per file and exits 1 only for findings at
  `--fail-on` severity or above (default `S1`).
- `--brief` compiles the active rules into a short instruction for the writing model.
- `revision_diff` classifies each occurrence as resolved, remaining, introduced or kept, and exits 1
  when any is introduced. `verify_gates.js` runs the same comparison as its P5 step.

## Optional project check

A project that wants the check on edit or commit declares it in `.jstack/project.json`. The command
runs without a shell, so write the installed script path out in full; the path changes with the
installed plugin version. The declaration takes effect only after the existing project-check
approval.

```json
{
  "schemaVersion": 1,
  "unavailable": "unknown",
  "checks": [
    {
      "id": "prose-lint",
      "run": ["node", "/ABSOLUTE/PLUGIN/payload/skills/humanize/scripts/prose_lint.js", "--fail-on", "S1", "{files}"],
      "cwd": "",
      "paths": ["README.md", "docs/**/*.md"],
      "on": ["edit", "commit"],
      "timeoutSeconds": 3
    }
  ]
}
```

Keep the default severity for commit gates: S2 and S3 findings depend on context and are review
material, not a reason to block a commit.
