---
description: Inspect project checks or record a setup decision
argument-hint: "status | status --checks | recommend | configured [repository] | without-setup [repository] | reopen [repository] | advice off | advice on"
allowed-tools: Read, Bash(node:*), AskUserQuestion
---

# jstack Project Checks

Use the packaged decision command in the current project. The decision is stored
in the worktree-specific Git directory or a user-local state cache, or, when the user
chooses the repository scope, in the clone's common Git directory. It does not
create `.jstack/`, install a checker, format files, or change hook trust.

Run status first:

```bash
node "${CLAUDE_PLUGIN_ROOT}/runtime/project-hooks/decision_cli.js" status
```

`source` says where the decision in force comes from: `worktree` (this worktree's own),
`repository` (inherited from the clone's repository scope) or `none`. `projectConfig`
reports the repository's `.jstack/project.json` and whether its current content is the one
approved. When the user asks what is actually enforced, add `--checks`: it lists, for the
tracked files, the checks that run after an edit and at a commit, whether each checker can
be found (with an install hint when not), and the gaps. It runs no checker.

```bash
node "${CLAUDE_PLUGIN_ROOT}/runtime/project-hooks/decision_cli.js" status --checks
```

For a user-requested recommendation, inspect only the named changed files. This
does not approve setup, create a manifest, or run a checker. Include one `--path`
per project-relative file; without paths, the result is `no-check`.

```bash
node "${CLAUDE_PLUGIN_ROOT}/runtime/project-hooks/decision_cli.js" recommend --path src/example.py
```

If the user invoked this command with `configured` or `without-setup`, that
argument is their explicit choice. If there is no choice, ask the user to select
one of those two options and wait for the answer. Silence, existing config files,
or the current project type do not supply approval. `reopen` is also an explicit
user choice. Do not invoke `choose` or `reopen` without that evidence.

After the explicit choice, run exactly one command with the corresponding value.
Use the host message or command invocation identifier as `REF`; if the host does
not expose one, use `claude-command:project-checks` for a direct command invocation.
Never put the user's message text in the reference.

```bash
node "${CLAUDE_PLUGIN_ROOT}/runtime/project-hooks/decision_cli.js" choose configured --host claude --message-ref REF
node "${CLAUDE_PLUGIN_ROOT}/runtime/project-hooks/decision_cli.js" choose without-setup --host claude --message-ref REF
node "${CLAUDE_PLUGIN_ROOT}/runtime/project-hooks/decision_cli.js" reopen --host claude --message-ref REF
```

When the user asks for the choice to cover every worktree of this clone, or invoked the
command with `repository` (for example `configured repository`), add `--scope repository`
to that one line. A worktree with no decision of its own then follows it; a decision made in
a worktree still wins there, and `reopen` in that worktree returns it to the repository
choice. The repository scope stays local to this clone: another clone or machine decides
independently. Do not choose the repository scope on the user's behalf.

```bash
node "${CLAUDE_PLUGIN_ROOT}/runtime/project-hooks/decision_cli.js" choose configured --scope repository --host claude --message-ref REF
```

`configured` also approves the current `.jstack/project.json`, when the repository has
one: its declared checks run only while the file keeps that content. Before running the
choice, show the user the declared commands (`checks[].run`), since they are repository
commands that will run on their machine. An invalid file is refused; report the error and
record nothing. After the file changes, its declared checks report `[UNKNOWN]` until the user
approves it again with `configured`.

Run only the one line matching the user's answer. Report the recorded choice and
state location. A `configured` decision allows the existing project hook to run
checks at its documented boundaries: right after an edit, the fast linters on the
changed files (Ruff, Biome, ESLint, `go vet`) and the project's configured Python type
checker, which reports only the errors that edit added (compared with a snapshot taken
before it, within a time budget; a checker too slow for that waits for the commit); at a
commit, everything selected,
including the project's own lint and typecheck scripts and its configured Python type
checker; it does not select a formatter or authorize
creating `pyproject.toml`. An approved `.jstack/project.json` adds its declared checks at
the phases they name (`edit`, `commit`) for the changed paths their globs cover, and may set
`unavailable: deny` and `timeoutSeconds`, so that a missing checker or a timeout blocks the
commit instead of staying unknown. If a checker or project manifest is missing, describe
the gap and ask separately before changing project files. A `without-setup`
decision keeps persistent jstack project checks inactive; the user can still request
a one-off check. An undecided project is also inactive: the hooks run no project
checks, and a decision is recorded only when the user runs this command. While it
is undecided or configured, the hooks still strongly recommend, once per session,
lint rules that fit the project where none exist, and turning checks on where rules
exist unenforced. `without-setup` ends that recommendation along with the checks.

When the hook recommends lint rules, or the project has none of its own for a
language being changed, strongly recommend setting them: follow the
repository-setup skill
(`skills/setup/references/lint-setup.md`).

When the user does not want the recommendation in this project, turn off only that;
project checks stay as chosen. `advice on` brings it back. Run it only for the
user's own request or answer, never for silence or "later":

```bash
node "${CLAUDE_PLUGIN_ROOT}/runtime/project-hooks/decision_cli.js" advice off --host claude --message-ref REF
```
