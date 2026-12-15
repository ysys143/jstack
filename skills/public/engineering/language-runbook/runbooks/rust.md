# Rust runbook

Language layer for Cargo projects and workspaces.

## Project commands

Read `Cargo.toml` (`[workspace]` members, `[lints]`, `[profile.*]`),
the `[alias]` table of Cargo's config file, and `rust-toolchain.toml`. Use any task runner
the project already has (`justfile`, `Makefile.toml`, CI workflow).

The usual set, with `--workspace` in a workspace: `cargo build`, `cargo test`,
`cargo clippy --all-targets -- -D warnings`, and `cargo fmt --check`. Run them
before claiming done.

## Rules

### rust.no-unwrap-in-lib

- **Rule:** In library code, return `Result` or `Option` instead of calling `unwrap()` or `expect()` on values that depend on input; keep them for tests and for invariants the `expect` message explains.
- **Why:** A panic in a library unwinds the caller's thread with no chance to handle the error.
- **Check:** lint: Clippy `clippy::unwrap_used` and `clippy::expect_used` (restriction group, allowed by default; enable them in `[lints.clippy]`).
- **Source:** https://doc.rust-lang.org/book/ch09-03-to-panic-or-not-to-panic.html · https://rust-lang.github.io/rust-clippy/master/index.html#unwrap_used

### rust.safety-comment

- **Rule:** Precede every `unsafe` block and `unsafe impl` with a `// SAFETY:` comment that says why its requirements hold, and inside an `unsafe fn` wrap each unsafe operation in its own `unsafe {}` block.
- **Why:** Without the comment the next editor cannot tell which invariant the code relies on, and an `unsafe fn` body otherwise hides which operations are unsafe.
- **Check:** lint: Clippy `clippy::undocumented_unsafe_blocks` (restriction); rustc `unsafe_op_in_unsafe_fn` (warn by default from edition 2024, allow before).
- **Source:** https://rust-lang.github.io/rust-clippy/master/index.html#undocumented_unsafe_blocks · https://doc.rust-lang.org/rustc/lints/listing/allowed-by-default.html#unsafe-op-in-unsafe-fn

### rust.lints-deny

- **Rule:** Declare lint levels in the `[lints]` table of `Cargo.toml` (or `[workspace.lints]` with `lints.workspace = true` in each member) and run Clippy with `-D warnings` in CI.
- **Why:** Warnings do not fail `cargo build` or `cargo clippy`, so warn-level lints are read once and then ignored.
- **Check:** flag: `cargo clippy --all-targets -- -D warnings`.
- **Source:** https://doc.rust-lang.org/cargo/reference/manifest.html#the-lints-section · https://doc.rust-lang.org/cargo/reference/workspaces.html#the-lints-table

### rust.no-lock-across-await

- **Rule:** Drop a `std::sync::Mutex` guard before any `.await`; use `tokio::sync::Mutex` only when the lock must be held across an await.
- **Why:** A `std` guard held across `.await` makes the future non-`Send` and can block the worker thread that another task needs to release the lock.
- **Check:** lint: Clippy `clippy::await_holding_lock` (suspicious group, warn by default).
- **Source:** https://rust-lang.github.io/rust-clippy/master/index.html#await_holding_lock · https://tokio.rs/tokio/tutorial/shared-state

### rust.no-blocking-in-async

- **Rule:** In async code, move blocking work such as `std::fs` calls, `std::thread::sleep` and long CPU loops to `tokio::task::spawn_blocking`, or use the async equivalent.
- **Why:** Code that does not reach an `.await` for a long time stops every other task on that worker thread.
- **Check:** lint: Clippy `clippy::disallowed_methods`, with `std::thread::sleep` and the project's blocking calls listed under `disallowed-methods` in `clippy.toml`.
- **Source:** https://docs.rs/tokio/latest/tokio/#cpu-bound-tasks-and-blocking-code · https://rust-lang.github.io/rust-clippy/master/index.html#disallowed_methods

### rust.checked-conversions

- **Rule:** Convert between integer types with `TryFrom` or `try_into()`, and use `checked_*` arithmetic where a value can go out of range; do not use `as` for these.
- **Why:** `as` truncates silently, and release builds do not check arithmetic overflow because `overflow-checks` is off in the release profile.
- **Check:** lint: Clippy `clippy::cast_possible_truncation` (pedantic), `clippy::as_conversions` and `clippy::arithmetic_side_effects` (restriction); flag: `overflow-checks = true` in `[profile.release]`.
- **Source:** https://doc.rust-lang.org/reference/expressions/operator-expr.html#numeric-cast · https://doc.rust-lang.org/cargo/reference/profiles.html#overflow-checks

### rust.no-discard-must-use

- **Rule:** Do not discard a `Result` or other `#[must_use]` value with `let _ =`; handle it or propagate it with `?`.
- **Why:** `let _ =` silences the `unused_must_use` warning, so a failed write goes unnoticed.
- **Check:** lint: Clippy `clippy::let_underscore_must_use` (restriction).
- **Source:** https://rust-lang.github.io/rust-clippy/master/index.html#let_underscore_must_use

## Links

- [Rust test procedure (test-driven-development)](../../tdd/langs/rust.md)
- [Lint rule setup (repository-setup)](../../setup/references/lint-setup.md)
