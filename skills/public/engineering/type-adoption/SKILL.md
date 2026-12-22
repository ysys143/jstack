---
name: type-adoption
description: "Bring strict types to an untyped codebase, enforced by hooks. Triggers: 타입 도입, 타입 강화."
---

# Type adoption — make strict types real, then keep them enforced

Use this when a codebase has no type checker, or one so loose that `Any` hides most
mismatches, and the goal is a strict contract that stays enforced: Python under mypy or
another checker, JavaScript or TypeScript under `tsc` and typed ESLint, and the data that
crosses between them. The work has two halves. First drive the existing errors to zero
without changing behavior. Then hand the rules to the project hooks and CI, so the
contract cannot quietly decay. Stopping after the first half leaves a number that drifts
back up.

## 1. Diagnose before you change anything

- Read what exists: the type checker, its configuration and strictness, the linters, the
  CI jobs that run them, and the rules enabled only by a CI flag. A rule switched on by
  `--select` in one script is not part of the project's configuration.
- Measure the baseline with the strict settings you intend to adopt, in a run that writes
  no file. Record the command, the revision and the count per tool and per file.
- Save each checker's machine-readable output and turn it into a baseline:
  `node "${JSTACK_PLUGIN_ROOT}/skills/type-adoption/scripts/type_ratchet.js" measure --tool mypy --input mypy.json --exit-code "$status" --output baseline-mypy.json`,
  where `$status` is the checker's own exit status. mypy and
  `tsc` print nothing on a clean project, so only status 0 makes an empty output a zero; without
  it the script refuses it. A checker that printed nothing did not measure, and an empty
  measurement is never a zero.
- Count the suppressions that already hide diagnostics (`type: ignore`, `noqa`,
  `@ts-ignore`, `eslint-disable`) with `suppressions`. They are debt the
  baseline does not show.

## 2. Set the target

Choose the strict settings per language from the lint setup guide of the `setup`
skill, section "Type checkers and suppressions": mypy `strict` with the
`disallow_any_*` family and `warn_unused_ignores`, Ruff `ANN401`, `TID251`, `PGH003` and
`PGH004`, and typed ESLint `no-unsafe-*` with inline disables turned off. Start from
`assets/pyproject-strict.toml` and `assets/eslint.types.mjs`, and adapt them to the
project's versions and layout.

Decide the suppression policy before work starts: none, or only through the exception
registry. Every exception names its path, the text it covers, the reason and the condition
to revisit it. An exception that covers nothing is stale and fails the check, so the
registry shrinks with the code.

## 3. Ratchet: no new errors, then zero

1. **Stop the growth.** Run `compare` against the baseline on every change, so a change can
   remove errors but never add one. Keys ignore line numbers, so an error that only moved
   is not new.
2. **Drive the count to zero** in independent slices: by module, by layer, or by the files
   with the most errors. Measure each slice with the same command as the baseline. A
   slice's own numbers are evidence for that slice only; the final claim needs one run over
   the whole project.
3. **Forbid suppressions outright** once the count is zero: `suppressions` with the
   registry exits 1 on any suppression it does not cover.

Watch the count grow before it falls. Typing a function exposes mismatches that `Any`
hid, so file completion is the leading indicator, not the total.

## 4. Fix the boundaries, not only the annotations

Data that enters from outside (HTTP bodies, JSON files, messages, another language) is
`Any` until something checks it. A cast that only tells the checker what the data is
believed to be is a claim, not a check.

- Validate at the boundary with a schema, and keep the unvalidated value typed as unknown
  until it passes. The typed ESLint asset includes a rule that rejects a type assertion on
  a parsed body before validation.
- Where two languages exchange data, give the shape one origin and generate the other side
  from it, with a check that fails when the generated file drifts. See
  `references/boundary-contracts.md`.

## 5. Preserve behavior while retyping

A type rewrite changes code that tests may not reach. Review every slice against the eight
mutation classes in `references/mutation-catalog.md`, and run the code on its real paths:
the stores, services and browsers it talks to in production, not only unit tests that mock
them. When a regression is found, compare with the baseline revision before deciding which
change caused it.

## 6. Hand enforcement to the hooks and CI

The contract is finished only when something blocks a change that breaks it.

1. Put every rule in the configuration the project hooks read: `[tool.ruff]` `select`,
   `[tool.mypy]`, the ESLint configuration or the `lint` script, the `typecheck` script.
   A rule kept only in a CI command is invisible to the hooks.
2. Declare what no checker configuration expresses in `.jstack/project.json`: the
   suppression ratchet, generated-contract drift checks, a linter for files outside any
   manifest. Set `unavailable: deny` so a missing tool cannot pass silently. An example is
   in `assets/project.json`. Copy `scripts/type_ratchet.js` into the repository (for example
   `tools/type_ratchet.js`) so the hook and CI run the same file; the plugin path differs
   per machine.
3. Ask the user to turn project checks on with `/jstack:project-checks configured`, with the
   repository scope when worktrees are used for parallel work. Approving `configured` also
   approves the declared commands; show them first.
4. Check what is enforced with `status --checks`: every check after an edit and at a
   commit, and whether its tool is found in each worktree's `.venv` or `node_modules`.
5. Plant one violation per rule, run the hook path and the CI command, see each fail, and
   remove the violations. A rule that has never rejected anything has not been tested.
6. Run the same commands in CI, including the checks hooks cannot run, and make CI use the
   same tool versions as the lock files. CI differs from a laptop in ways that break
   checks; see `references/measurement-pitfalls.md`.

## Report

State, per tool, the baseline count, the final count and the command that measured both,
on the revision you name. List the remaining exceptions with their reasons. Say which rules
the hooks enforce, which only CI enforces, and which nothing enforces yet. A count is done
only when the whole-project run shows it; a slice that reached zero on its own branch is
not done until the merged code does.

## Boundaries

| Need | Use |
| --- | --- |
| Choosing lint rules for a project, or a lint setup pass | `setup` skill |
| Turning project checks on or off, and what they run | `/jstack:project-checks` |
| Deciding whether finished work is complete | `verify` skill |
| Restructuring code without changing behavior | `cleanup` skill |
