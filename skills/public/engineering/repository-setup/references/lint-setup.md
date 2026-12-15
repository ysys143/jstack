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

### Rust

Clippy leaves the lints below off by default, and a warning never fails a build.
Propose them for library code that a caller depends on.

| Setting | What it catches | Source |
|---|---|---|
| Lint levels in the `[lints]` table of `Cargo.toml` (or `[workspace.lints]` with `lints.workspace = true` in each member), and `cargo clippy --all-targets -- -D warnings` in CI | Warnings do not fail `cargo build` or `cargo clippy`, so warn-level lints are read once and then ignored | https://doc.rust-lang.org/cargo/reference/manifest.html#the-lints-section · https://doc.rust-lang.org/cargo/reference/workspaces.html#the-lints-table |
| `clippy::unwrap_used` and `clippy::expect_used` (restriction group) | `unwrap()` or `expect()` on values that depend on input: a panic in a library unwinds the caller's thread with no chance to handle the error | https://doc.rust-lang.org/book/ch09-03-to-panic-or-not-to-panic.html · https://rust-lang.github.io/rust-clippy/master/index.html#unwrap_used |
| `clippy::undocumented_unsafe_blocks` (restriction) and rustc `unsafe_op_in_unsafe_fn` (warn by default from edition 2024, allow before) | An `unsafe` block or `unsafe impl` without a `// SAFETY:` comment, and unsafe operations inside an `unsafe fn` without their own `unsafe {}` block | https://rust-lang.github.io/rust-clippy/master/index.html#undocumented_unsafe_blocks · https://doc.rust-lang.org/rustc/lints/listing/allowed-by-default.html#unsafe-op-in-unsafe-fn |
| `clippy::cast_possible_truncation` (pedantic), `clippy::as_conversions` and `clippy::arithmetic_side_effects` (restriction), and `overflow-checks = true` in `[profile.release]` | `as` truncates silently, and release builds do not check arithmetic overflow because `overflow-checks` is off in the release profile | https://doc.rust-lang.org/reference/expressions/operator-expr.html#numeric-cast · https://doc.rust-lang.org/cargo/reference/profiles.html#overflow-checks |
| `clippy::let_underscore_must_use` (restriction) | `let _ =` silences the `unused_must_use` warning, so a failed write goes unnoticed | https://rust-lang.github.io/rust-clippy/master/index.html#let_underscore_must_use |

### C

Set these in the project's build files, not only on a local command line, so CI
runs them too.

| Setting | What it catches | Source |
|---|---|---|
| `-Wall -Wextra -Werror` | Warnings for implicit declarations, sign comparisons and format mismatches point at real bugs, and they never stop a build by default | https://gcc.gnu.org/onlinedocs/gcc/Warning-Options.html |
| `-Wformat -Wformat-security`, or `-Wformat=2` | A format string from input can read or write memory through conversions such as `%x` and `%n` | https://cmu-sei.github.io/secure-coding-standards/sei-cert-c-coding-standard/rules/input-output-fio/fio30-c/ · https://gcc.gnu.org/onlinedocs/gcc/Warning-Options.html |
| A test build with `-fsanitize=address,undefined -fno-omit-frame-pointer -g`; `-fsanitize=signed-integer-overflow` is part of `undefined`, and Clang's `-fsanitize=unsigned-integer-overflow` is not | Out-of-bounds writes, use-after-free and signed overflow usually corrupt memory silently; signed overflow is undefined behavior, so the compiler may delete a check that runs after it; unsigned arithmetic wraps to a small value | https://clang.llvm.org/docs/AddressSanitizer.html · https://clang.llvm.org/docs/UndefinedBehaviorSanitizer.html · https://cmu-sei.github.io/secure-coding-standards/sei-cert-c-coding-standard/rules/integers-int/int32-c/ |
| clang-tidy `bugprone-suspicious-realloc-usage` | `p = realloc(p, n)`: when `realloc` fails it returns a null pointer and keeps the old block, so the only pointer to it is lost | https://clang.llvm.org/extra/clang-tidy/checks/bugprone/suspicious-realloc-usage.html |
| clang-tidy `cert-err33-c` | Unchecked return values of standard library calls that report failure, such as `malloc`, `fopen`, `fread`, `fwrite` and `fclose`; an unchecked failure turns into a null dereference or silently lost data | https://cmu-sei.github.io/secure-coding-standards/sei-cert-c-coding-standard/rules/error-handling-err/err33-c/ |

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
