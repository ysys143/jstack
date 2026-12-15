---
name: language-runbook
description: "Load per-stack coding rules picked from the project's manifests. Triggers: 코딩 규칙, 런북."
---

# Language runbook — the project's files pick the rules

A runbook is a short list of coding rules for one stack. Each rule names the
failure it prevents and the check that catches it. This skill loads only the
runbooks that match the files being edited, applies the user's own runbooks
on top, and stops when nothing matches. It does not give general advice.

## Phase 0: route by the edited file — load only what matches

Start at the directory of the file being edited and walk up to the nearest
directory that holds a manifest from this table; in a monorepo that nearest
manifest decides, not the repository root. This is the same nearest-manifest
walk the jstack project hooks use. Load the matching runbooks and no others.

| Detected | Language layer | Framework layer |
|---|---|---|
| `pom.xml` · `build.gradle` · `build.gradle.kts` | `runbooks/java.md` | `runbooks/spring.md` when `org.springframework.boot` is a dependency |
| `pyproject.toml` · `setup.py` · `requirements*.txt` | `runbooks/python.md` | `runbooks/fastapi.md` when `fastapi` is a dependency |
| `Cargo.toml` | `runbooks/rust.md` | none |
| `CMakeLists.txt` · `configure.ac` · `meson.build` · `Makefile` **with `*.c`** | `runbooks/c.md` | none |
| `tsconfig.json` | `runbooks/typescript.md` | `runbooks/react.md` when `react` is a dependency |
| `package.json` with `react` and no `tsconfig.json` | none | `runbooks/react.md` |

- **`Makefile` alone decides nothing.** C is claimed only when `*.c` sources sit
  beside it. A mixed C/C++ tree is a question for the user, not a guess.
- **Load at most one language layer and its detected framework layers.** A task
  that edits files under two manifests loads each pair, and only then.
- **No match: say so and stop.** Go, plain JavaScript and every other stack have
  no runbook here; do not substitute general advice.
- **Detection is ambiguous: ask.** Two manifests in one directory, or a
  dependency you cannot read, are questions for the user.

## User runbooks come first

Bundled runbooks are the default. The user's own rules live outside the plugin,
so updates and reinstalls never touch them.

| Layer | Path |
|---|---|
| Profile runbook | `~/.jstack/profiles/<name>/runbooks/<stack>.md`, where `<name>` is `JSTACK_PROFILE`, else the `defaultProfile` setting of jstack's config file |
| User runbook | `~/.jstack/runbooks/<stack>.md` |
| Bundled runbook | `runbooks/<stack>.md` in this skill |

`<stack>` is the runbook file name the router selected, such as `python` or
`fastapi`. Read user and profile runbooks only for stacks the router selected.

**Apply in this order: the profile runbook, then the user runbook, then the bundled runbook.**
The layers overlay rule by rule; no file replaces another whole.

- **Same ID replaces.** A user rule whose ID matches a bundled rule replaces that rule.
- **New ID adds.** A user rule with an ID the bundle does not have is added.
- **`disable: <ID>` needs a reason.** A `### disable: <ID>` entry turns a bundled rule
  off only when it carries a `Reason`. Without one, ignore the entry and tell the user.
- **Moved IDs are ignored.** A user entry, `disable` included, whose ID a bundled
  runbook lists under `## Moved to lint setup` is ignored; tell the user that rule
  now lives in the `repository-setup` lint setup reference.
- **Say what changed.** When you apply a runbook, state in one line which bundled
  rules a user or profile runbook replaced or disabled, and from which file.

## Recording a rule the user changes

When the user asks to change a rule or says "from now on, do it this way" for a
stack, record it in the user runbook, not in this skill.

1. **Announce the target in one line before writing**: the file and the rule ID,
   for example "user runbook for `fastapi`, rule `fastapi.async-blocking`". Use the
   profile runbook only when the user names a profile.
2. **Write the same four fields as a bundled rule, plus two**: `Rule`, `Why`,
   `Check`, `Source`, then `Added` (the date) and `Origin: user instruction`.
3. **On a conflict, ask before replacing.** If the file already has an entry with
   that ID, show both and ask whether to replace it.
4. **To switch a bundled rule off**, write `### disable: <ID>` with `Reason`,
   `Added` and `Origin`.

**Never edit bundled runbooks, `rules/`, or any file in the installed plugin cache.**
A change there is lost on the next update and changes the rules for everyone.

## Runbook contract

Every runbook has three sections:

1. **`## Project commands`** — how to find and run this project's build, test,
   type check and lint commands from its own files. Run them before claiming done.
2. **`## Rules`** — one `### <stack>.<rule>` entry per rule with four fields:
   - **Rule:** one imperative sentence.
   - **Why:** the failure it prevents, in one sentence.
   - **Check:** begins with `lint:`, `flag:`, `test:` or `search:`, naming the
     rule ID, compiler flag, test or search that detects a violation; or
     `none:` followed by the reason no check exists.
   - **Source:** a primary source — official documentation, the lint's own
     docs, or a standard such as SEI CERT C.
3. **`## Links`** — the matching `test-driven-development` language guide and the
   `repository-setup` lint setup reference.

A rule belongs only if models get it wrong in practice or a check enforces it.

Each runbook loads on every matching edit, so it stays small: at most 6,144 bytes,
except `runbooks/typescript.md`, at most 8,192 bytes. The contract suite enforces both caps.

**Moved runbooks.** `runbooks/typescript.md` and `runbooks/react.md` moved here
without rewording and keep their original rule format. Instead of `## Rules`
entries, each has a `## Rule IDs` section that names the stable ID of every rule.
React rule IDs come from the Vercel rule file names in `rules/`.

## Files

| File | Role |
|---|---|
| `references/typescript-patterns.md` | Code examples for `runbooks/typescript.md` |
| `references/react-applying.md` | How to apply and measure `runbooks/react.md` |
| `rules/` and `rules/_sections.md` | The 78 Vercel React rules, unaltered, and their section order |
| `NOTICE`, `LICENSE.vercel-agent-skills`, `UPSTREAM.sha256` | Provenance of the moved content |

## Boundaries

| Task | Owner |
|---|---|
| Test procedure per language | `test-driven-development` |
| Choosing and enabling linters | `repository-setup` |
| Whether a change should merge | `review` |

## Limits

- Rules age with their tools. Lint IDs and framework APIs change between
  releases; confirm a rule against the version the project installs.
- A rule yields to the repository. When the project's own configuration or
  AGENTS.md decides otherwise, follow it and say so.
- Loading a runbook does not apply it. Only the named checks, when the project
  runs them, enforce anything.
