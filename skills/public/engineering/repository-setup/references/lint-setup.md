# Lint rule setup for a project

Every code project should have strict lint rules that fit it, and something that
enforces them. Recommend this strongly whenever either is missing: during a setup
pass, when the project hook says so, and when you notice it while doing other work.
"The task was something else" is not a reason to stay quiet.

Recommending is not applying. Writing configuration, installing a tool and turning
checks on each need the user's approval; one approval of a stated proposal covers
the items it names. When the user declines, record it with
`/jstack:project-checks advice off` and stop recommending in that project. That turns
off only the recommendation: checks already on stay on.

## 1. Read the project before choosing a rule

| Read | What it decides |
| --- | --- |
| Languages, runtime versions, package manager, subprojects | Which linters, which syntax upgrades, where each configuration lives |
| Frameworks and libraries in the manifests | Framework rule groups that apply here |
| Existing linter, formatter, type checker, CI jobs, editor settings | What is already enforced; keep the tool the project uses |
| What the code does: server, CLI, library, UI, data pipeline | Which failure classes matter: async, security, accessibility, public typing |
| Violation counts under the candidate rules | The cost of each group, and whether it needs a ratchet |

Measure violations with a read-only run that writes no file. If the linter is not
installed, say so and ask before downloading it.

## 2. Derive a strict rule set from that reading

Start strict and remove what does not fit, with a reason for each removal. A
starter preset pasted unchanged is not a project rule set.

| Language | Baseline | Add when the project shows it |
| --- | --- | --- |
| Python (Ruff) | `E`, `W`, `F`, `I`, `UP`, `B`, `SIM`, `RUF` | `ASYNC` async code · `S` untrusted input · `PT` pytest · `DTZ` time zones · `ANN` typed public API · `DJ` Django · `FAST` FastAPI · `NPY`, `PD` data work |
| TypeScript (ESLint) | typescript-eslint `strictTypeChecked` and `stylisticTypeChecked` | React hooks rules · accessibility rules for a UI · import boundary rules for layered packages |
| JavaScript or TypeScript on Biome | recommended rules, then `correctness`, `suspicious`, `security` or `a11y` rules the code needs | Stay on Biome; do not add ESLint beside it |
| Go (golangci-lint) | `errcheck`, `govet`, `staticcheck` | `gosec` untrusted input · `revive` public packages |
| Rust (Clippy) | `[lints]` in `Cargo.toml` denying `clippy::all` | selected `pedantic` lints, also at `deny`, for a published library |

Rule and preset names change between releases. Check each one against the
documentation of the version this project installs before proposing it.

## 3. Existing violations

Do not turn a rule off for the whole project because old code breaks it. Keep the
rule for new code and ratchet the old: per-file ignores or the tool's baseline,
listed in the proposal with the count, so the debt is visible. Do not reformat or
auto-fix the tree as part of setup; offer that as a separate change.

## 4. Propose, then apply

The proposal states, in this order: the tool and version, each rule group with the
evidence from this project that calls for it, what was left out and why, current
violation counts and the ratchet, the files to be written, and the packages to be
installed.

After approval, write the configuration where the project hook finds it: `ruff.toml`
or `[tool.ruff]` in `pyproject.toml`; an ESLint or Biome configuration or a
`scripts.lint` entry in `package.json`; `.golangci.yml`, which makes the hook run
`golangci-lint`; `[lints]` in each crate's `Cargo.toml` at `deny`, since a warning
does not fail the hook. A Python or JavaScript project also needs its manifest for
the hook to select a checker. A project that already uses another linter keeps it:
the hook does not run it, so enforce it in CI and say that. Propose the same command
for CI. Then ask the user to turn checks on with `/jstack:project-checks configured`.

## 5. Prove the rules fire

Plant one violation of a rule the project chose, run the exact command the hook and
CI run, see it fail, and remove the violation. A configuration that has never
rejected anything has not been tested. Report the command, its output and the rules
still unenforced.
