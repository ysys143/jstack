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

## Moved to lint setup

These rule IDs moved to the Rust section of the lint setup reference on
2026-12-15, because a Clippy or Cargo setting enforces each of them:
`rust.no-unwrap-in-lib`, `rust.safety-comment`, `rust.lints-deny`,
`rust.checked-conversions`, `rust.no-discard-must-use`.

## Links

- [Rust test procedure (test-driven-development)](../../tdd/langs/rust.md)
- [Lint rule setup (repository-setup)](../../setup/references/lint-setup.md)
- [Rust lints and flags (repository-setup lint setup)](../../setup/references/lint-setup.md#rust)
