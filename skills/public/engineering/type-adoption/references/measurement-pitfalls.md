# Measurement pitfalls

A type campaign is steered by counts. Each of these produced a wrong count or a check that
passed without checking.

## Counts that lie

- **An empty measurement looks like zero.** A checker that crashed, timed out or ran on no
  files prints nothing. Treat empty output as unmeasured, and make the measuring command
  refuse it (`type_ratchet.js measure` does).
- **A stale per-slice cache looks like unfinished work.** A slice measured on its own branch
  keeps that number after merge, while later merged work may have fixed or broken the same
  files. Re-measure on the merged code before reporting progress or completion.
- **A path-limited run misses callers.** Checking only the edited files misses the errors
  an edit causes in code that imports them. Type-check the whole project, using the
  checker's incremental cache for speed.
- **A rule enabled only by a flag is invisible.** `ruff check --select ANN401` in one script
  enforces nothing elsewhere. Put rules in the configuration file.
- **A separate lint configuration is skipped.** A typed ESLint configuration in its own file
  runs only where a command names it. Add it to the `lint` script the hooks and CI run.

## CI differs from a laptop

- **Tool versions.** Pin the type checker and linters in the lock files and run them from
  there; a globally installed checker reports a different set of errors.
- **`CI=true` changes typed ESLint.** typescript-eslint infers a single-run program when it
  sees `CI=true` and caches type information for the whole run. A test that rewrites a
  fixture and lints it again then reads the old program. Set
  `parserOptions.disallowAutomaticSingleRunInference: true` where a test lints rewritten
  files.
- **Container context.** A test helper that names a local Docker context (for example a
  developer VM) fails on a runner that only has the default context. Read the context from
  an environment variable with the local value as the default.
- **Missing tools are silent unless configured otherwise.** A hook that cannot find the
  checker reports an unknown result, not a failure. Install the project's environment in
  each worktree and set `unavailable: deny` in `.jstack/project.json` where a missing
  checker must block.

## Report the number with its conditions

A count is a claim about one command on one revision. Give both. When the count changed
because the set of checked files changed, say so instead of calling it progress.
