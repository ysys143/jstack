# Language runbooks: one skill that routes to per-stack coding rules

Status: accepted on 2026-12-15. The maintainer answered every open decision (see
"Decisions"), and the skill was implemented as `language-runbook` on branch
`docs/language-runbooks-design`. Sections below keep the original proposal text
where it still holds; the working name `language-rules` became `language-runbook`.

## Problem

jstack carries coding rules for exactly two stacks, each as its own public skill:

| Skill | Origin | Invocation |
| --- | --- | --- |
| `typescript-best-practices` | Adapted from pstack (MIT) in jstack 0.0.1 | explicit |
| `react-performance` | Vercel `agent-skills` at `063bee9` (MIT), 78 rules | automatic |

Neither was chosen as part of a language plan; both arrived with an upstream
import. Other stacks have no coding rules. Python, Rust, Java (Spring), Go, C,
JavaScript and TypeScript have test procedure only, in
`skills/public/workflow/test-driven-development/langs/`, and lint enforcement only,
in `runtime/project-hooks/` and `repository-setup/references/lint-setup.md`.

Measured on 2026-12-15 over the maintainer's Claude session logs (three profiles,
3,329 skill invocations across 191 skills):

- `react-performance`, `typescript-best-practices` and `web-interface` were invoked
  zero times, automatically or by slash command. The same scan finds other skills
  (`test-driven-development` 5, `wdl:verify` 10), so the count works.
- `react-performance` still appeared in the skill listing of 2,733 sessions. It
  paid the listing cost without being used.
- Scope of that measurement: Codex, AGY and the second machine were not scanned,
  and the logged projects are mostly not React. Zero shows no demand in this
  environment; it does not show the rules are poor.

An earlier WDL review compared 67 per-stack specialist skills from
`jeffallan/claude-skills` (`fastapi-expert`, `spring-boot-engineer`,
`rust-engineer` and others) and declined to copy them: one public skill per stack
multiplies routing collisions and the always-loaded listing cost.
`docs/skill-routing-principles-20260915.md` states the same policy: expose only
entry points that earn their listing cost and keep narrower procedures behind them.

The maintainer wants rules for Java/Spring, Python/FastAPI, Rust and C, without
one skill per stack.

## Goals

1. One public skill routes to per-stack runbooks. The listing carries one entry,
   whatever the number of stacks.
2. Routing is decided by files in the project, not by the model's guess, and loads
   only the runbooks that match.
3. Initial stacks: Java + Spring, Python + FastAPI, Rust, C, plus TypeScript and
   React moved from the two existing skills.
4. Every rule in a runbook names a check that detects a violation (a lint rule, a
   compiler flag, a test, a search) or says plainly that none exists.
5. Existing slash calls keep working or the break is decided and announced.

## Non-goals

- General idioms the model already writes correctly. A runbook that restates
  "use type hints" or "prefer `Optional` over null" adds tokens and no behavior.
- Test procedure. `test-driven-development/langs/` owns it; runbooks link to it.
- Lint configuration. `repository-setup` owns choosing and enabling linters;
  runbooks name the rule IDs that enforce their rules and link there.
- One public skill per stack.

## Proposed shape

### Skill and files

Working name, now final: `language-runbook` (see Decisions). Proposed source layout:

```text
skills/public/engineering/language-runbook/
  SKILL.md                 router, runbook contract, limits
  runbooks/
    java.md                language layer
    spring.md              framework layer, loaded with java.md
    python.md
    fastapi.md             loaded with python.md
    rust.md
    c.md
    typescript.md          moved from typescript-best-practices
    react.md               moved from react-performance; points at rules/
  rules/                   Vercel's 78 React rules, unchanged, with their NOTICE
  NOTICE
  tests/run_tests.ts
```

`typescript-best-practices` and `react-performance` stop being separate bodies.
Their content moves without rewording in the first phase, so the move and any
content change are reviewed separately.

### Router

`SKILL.md` Phase 0 follows the pattern `test-driven-development` already uses:
read the manifests, load exactly the matching files, ask when detection fails.

| Detected | Language layer | Framework layer |
| --- | --- | --- |
| `pom.xml` or `build.gradle(.kts)` | `java.md` | `spring.md` when `org.springframework.boot` is a dependency |
| `pyproject.toml`, `setup.py` or `requirements*.txt` | `python.md` | `fastapi.md` when `fastapi` is a dependency |
| `Cargo.toml` | `rust.md` | none |
| `CMakeLists.txt`, `configure.ac`, `meson.build` or `Makefile` with `*.c` sources | `c.md` | none |
| `tsconfig.json` | `typescript.md` | `react.md` when `react` is a dependency |
| `package.json` with `react` and no `tsconfig.json` | none | `react.md` |

Rules carried over from the TDD router: a `Makefile` alone decides nothing; a mixed
C/C++ tree is a question for the user. Added for this skill:

- **Route by the file being edited, not only the root.** In a monorepo the nearest
  manifest above the edited file decides. `runtime/project-hooks/select.ts`
  (`findSubproject`) already finds that manifest for Python, JavaScript, Go and
  Rust. The router is Markdown, so it states the same nearest-manifest rule in
  prose and does not reuse that code.
- **Load at most one language layer and its detected framework layers.** A task
  that spans two stacks loads each pair only when it edits files in both.
- **No match: say so and stop.** The skill does not fall back to general advice.

### Runbook contract

Every runbook has the same three sections, and the suite checks them.

1. **Project commands.** How to find and run this project's build, test, type
   check and lint commands from its own files (`mvn`/`gradle` tasks, `pyproject`
   scripts, `cargo` aliases, `make` targets). Run them before claiming done.
2. **Rules.** Each rule is one entry with four fields:
   - *Rule*: one imperative sentence.
   - *Why*: the failure it prevents, in one sentence.
   - *Check*: the lint rule ID, compiler flag, test or search that detects a
     violation, or `none` with a reason.
   - *Source*: a primary source (official documentation, the lint's own docs, a
     standard such as SEI CERT C).

   A rule belongs only if models get it wrong in practice or a project-specific
   check enforces it. Candidates to evaluate, not yet accepted:
   - Spring: transaction boundaries on self-invocation, N+1 under lazy loading,
     field injection.
   - FastAPI: blocking calls inside `async def`, Pydantic v2 API changes, sharing
     one database session across requests.
   - Rust: `unwrap`/`expect` in library code, `unsafe` without a safety comment,
     Clippy lints left at warn.
   - C: compiler warning and sanitizer flags, bounds on string functions, integer
     overflow in size arithmetic.
3. **Links.** The matching `test-driven-development/langs/` guide and
   `repository-setup/references/lint-setup.md`.

A size cap per runbook keeps one stack from dominating a load. No existing
per-file byte budget for references was found in the repository (suites set
floors, not ceilings), so the cap is set here: 6,144 bytes per runbook and 8,192
bytes for the moved `typescript.md`, stated in `SKILL.md` and enforced by the
contract suite.

### Invocation and listing cost

The skill replaces `react-performance`'s automatic entry. Net listing change is
one entry removed and one added; the new description must stay within the
100-column limit and the jstack share must stay at or under 5,000 characters, as
the `host-audit` suite already enforces.

Automatic invocation is the default proposal: rules help only if they load while
the code is written, and the measured zero for the explicit
`typescript-best-practices` suggests users do not remember to call such a skill.
The risk is loading on every coding task; the router's "no match, stop" rule and
the size cap bound that cost. An alternative is to keep the skill explicit and let
the existing project hook, which already detects the language at edit time, point
to it. See Decisions.

### Existing names

The catalog already records `react` as a lookup alias of `react-performance`.
Two ways to keep old names:

- **Native aliases.** `contracts/skill-catalog.md` allows a reviewed native alias:
  a short entry with `disable-model-invocation: true` pointing at the same body.
  `typescript-best-practices` and `react-performance` would become such entries.
  Unverified: whether an alias entry can tell the shared body which runbook to load.
  If it cannot, the alias loads the router, which then detects the stack as usual.
- **Lookup aliases only.** `jst catalog resolve typescript-best-practices` keeps
  answering, but `/jstack:typescript-best-practices` stops existing. The logs
  record no slash calls to either name, so the measured cost of this break is zero
  in this environment.

### Content sources

- Moved content (TypeScript, React) keeps its provenance: pstack and Vercel
  NOTICE entries and `upstreams.json` records move with the files.
- New runbooks are written in this repository, rule by rule, each with a primary
  source. Importing from `jeffallan/claude-skills` is possible only after its
  license is confirmed; this design did not confirm it.
- No rule is added because it sounds right. A rule without a check and without
  evidence that models get it wrong is cut.

## Verification

Contract (`tests/run_tests.ts`, run with `--deletion`):

- Every router row maps to an existing runbook, and every runbook is reachable
  from a row.
- Every rule entry has the four fields, and `Check` is a lint ID, flag, test or
  search, or `none` with a reason.
- Deleting a router row, a runbook section or a rule field makes an assertion fail.
- `host-audit` passes: one listing entry, description within limits.

Routing evaluation (`evals/`): fixture trees for each row (a Spring Boot
`pom.xml`, a FastAPI `pyproject.toml`, a Cargo workspace, a C `Makefile` with
`*.c`, a mixed C/C++ tree, a monorepo with two stacks) with the expected set of
loaded runbooks. Implemented as `evals/routing/language-runbook/`: each case has
a `tree/` and an `expected.json`; the contract suite parses the router table,
computes every outcome without a model call, and fails on a mismatch or on a
table row no case exercises.

Behavior evidence, separate from the contract: for each new runbook, a small set of
tasks where models commonly err (for example, a FastAPI endpoint that calls a
blocking client inside `async def`), run with and without the runbook through the
subscription runtime (`claude -p`, `codex exec`). A runbook that does not change
the outcome on its own target tasks is not shipped.

## Rollout

1. Skeleton, router, runbook contract and suite; move TypeScript and React without
   rewording; resolve the existing names. Port to WDL.
2. Python and FastAPI.
3. Java and Spring.
4. Rust.
5. C.

Each phase is one PR with its behavior evidence, ported to WDL before the next
release. After two releases, rerun the usage scan above to see whether the skill
loads and on which stacks.

## User runbooks

Added on 2026-12-15 at the maintainer's request. A user who wants a rule changed
records the change outside the plugin, so updates and reinstalls keep it.

- **Locations.** `~/.jstack/runbooks/<stack>.md` for the user, and
  `~/.jstack/profiles/<name>/runbooks/<stack>.md` for a profile, where `<name>` is
  `JSTACK_PROFILE`, else the default profile in `~/.jstack/config.json`. `<stack>`
  is the bundled runbook name the router selected. Project-level rules stay in the
  repository's AGENTS.md and are out of scope here.
- **Precedence.** Profile runbook, then user runbook, then bundled runbook.
- **Overlay, not replacement.** Every bundled rule has a stable ID
  (`fastapi.async-blocking`). A user rule with the same ID replaces the bundled
  rule; a new ID adds a rule; `### disable: <ID>` turns a bundled rule off only
  with a `Reason`. The moved runbooks list their IDs in a `## Rule IDs` section;
  React IDs come from the Vercel rule file names, so the rule files stay unaltered.
- **Recording.** On a request to change a rule, the agent announces the target
  file and ID in one line, writes `Rule`, `Why`, `Check`, `Source`, `Added` and
  `Origin: user instruction`, and asks before replacing an existing entry. It
  never edits bundled runbooks or the installed plugin cache.
- **Visibility.** When a runbook is applied, the agent states in one line which
  bundled rules a user or profile runbook replaced or disabled.
- **WDL port.** The paths become `~/.wdl/runbooks/` and
  `~/.wdl/profiles/<name>/runbooks/` there.

## Rust and C scope after the behavior evidence

Decided by the maintainer on 2026-12-15, after the behavior evidence in
`docs/prd/language-runbooks-evidence.md`. Rules whose check is a lint ID or a
compiler flag moved from `runbooks/rust.md` and `runbooks/c.md` to the Rust and C
sections of `repository-setup`'s lint setup reference. The two runbooks keep only
rules about judgment while writing code: Rust keeps `rust.no-lock-across-await`
and `rust.no-blocking-in-async`; C keeps the rules checked by a test or a search
(`c.sanitized-tests`, `c.bounded-strings`, `c.checked-size-arithmetic`).

Reasons: with the runbook in the prompt, Rust output did not differ on any
targeted rule and C differed in one narrow case; most of the moved rules are the
kind a configured tool catches whatever the model writes, which is the lint setup
reference's job. Each runbook lists the moved IDs under `## Moved to lint setup`,
and a user runbook entry that names a moved ID is ignored and reported.

## Decisions

Answered by the maintainer on 2026-12-15:

1. **Name**: `language-runbook`.
2. **Invocation**: automatic. The description stays within 100 display columns and
   the jstack listing share within 5,000 characters, as `host-audit` checks.
3. **Existing names**: `typescript-best-practices` and `react-performance` are
   removed with no native aliases, and the `react` lookup alias goes with them.
   Their content moved without rewording to `runbooks/typescript.md` and
   `runbooks/react.md` (with the 78 Vercel rules in `rules/`); only file paths
   and the names of removed neighbours changed. The Vercel license record,
   `UPSTREAM.sha256`, the `upstreams.json` records, the root `NOTICE.md` rows and
   the pstack provenance moved with them.
4. **Stacks**: Java + Spring, Python + FastAPI, Rust and C were written in this
   change, together with the TypeScript and React move. Go and plain JavaScript
   are out of scope.
5. **Content source**: written in this repository. No external skill text is
   copied, and every rule cites a primary source.
6. **Rollout**: one change instead of the five phases under "Rollout". Behavior
   evidence is in `docs/prd/language-runbooks-evidence.md`.

## Risks

- Rules that restate what the model already does well cost tokens on every load
  and change nothing. The behavior-evidence gate is the control.
- Automatic loading on unrelated tasks. The router's stop rule and the size cap
  bound it; the post-release usage scan measures it.
- Moving `react-performance` touches Vercel-derived files; their NOTICE, license
  file and `UPSTREAM.sha256` must move intact.
- Every runbook adds a suite and deletion controls, which lengthens the full
  contract run that releases already hold close to its 2,700-second budget.
