# jstack capability catalog

Public names and support ownership are declared in
[`contracts/skill-catalog.json`](contracts/skill-catalog.json). Use `jst catalog list`
for the grouped public inventory, and `jst catalog resolve OLD_NAME --host codex`
(or `claude`, `agy`, or `devin`) to resolve an old name. Lookup aliases are not native slash aliases.
The table preserves source-owner identities so verification ownership remains clear.


The package shares source workflows across the four hosts. Each host owns
its native skill discovery, hook protocol, and registration.

| Surface | Claude Code | Codex | Antigravity CLI | Devin CLI |
|---|---|---|---|---|
| Plugin delivery | Claude marketplace | Codex plugin registry | Native install from the shared plugin directory | `devin plugins install --local` links the managed directory; needs a signed-in account |
| Discovery | Namespaced skills, plugin commands, Claude agents | Namespaced skills | Namespaced skills; use AGY's native commands to inspect them | `/jstack:<skill>`; jstack's review agents are not registered, so a built-in subagent takes the role |
| Hook registration | Shared policies and Claude lifecycle hooks | Shared policies through Codex hook trust | Native PreToolUse and SessionStart; execution requires session evidence | PreToolUse, PostToolUse and SessionStart from its own file; Devin lets the call through when a hook fails |
| Dashboard | Command statusLine and existing usage views | Native TUI status_line | Native statusLine with Gemini and Claude/GPT 5h and 7d; on-demand AGY CLI usage | Not supported |
| Host-specific facilities | Viewer mod, post-edit checks, and opt-in asynchronous Stop | Codex hook and TUI contracts | No viewer mod, asynchronous Stop, or post-edit diagnostic registration; transcript and cost widgets have no verified AGY data source | No viewer mod, Stop hook, session migration, issue-report scan, or host-audit inventory |

The AGY CLI registration and versioned plugin listing are separate from
interactive verification of hook execution, explicit-only invocation, and
statusLine rendering. The owning contract tests cover input normalization and
rendering with recorded or constructed fixtures.

| Source owner | Public entry / role | Example request | Claude Code | Codex | Optional dependencies and limits | Verification scope |
|---|---|---|---|---|---|---|
| `agent-maintenance` | `operations/agent-maintenance` | “Migrate Claude or Codex project sessions” | Skill·five compatibility commands | Skill | Explicit target homes; Node 20; native migration engine and schema/writer checks | Owning branch contracts; recall engine migration tests; host discovery checked separately |
| `audit` | `workflow/review` | “Review code with confirmed defects first” | Skill and audit agent | Skill | Repository checkers; security requests add static finding contracts; reviews touching a security surface read the OWASP Cheat Sheet map | Includes security contracts and fixtures; comparison with the previous product is separate |
| `author` | `engineering/skill-creator` | “Write a new skill contract” | Skill | Skill | Codex has limits on Claude command, agent, and hook registration | Covered by the owning suite's contracts and deletion regressions |
| `bridge` | Support: `runtime-adaptation` | “Export a native package” | Conditional support; existing commands/agents retained | Conditional support; no native skill | `codex plugin` | Covered by the owning suite's contracts and deletion regressions |
| `cleanup` | `engineering/refactor` | “Remove duplicate and dead code” | Skill and cleanup agent | Skill | Language checkers | Covered by the owning suite's contracts and deletion regressions |
| `consult` | `workflow/second-opinion` | “Request an independent opinion” | Skill | Skill | Other host CLI and valid authentication | Covered by the owning suite's contracts and deletion regressions |
| `dashboard` | `operations/dashboard` | “Check usage status” | Skill·`/dashboard*`·opt-in hooks | Native statusline configuration skill | Host-specific entry selected at build/install; Codex CLI uses `/statusline` and `tui.status_line`, not the Claude command renderer | Covered by owning contracts and host-entry packaging checks; actual footer rendering requires host evidence |
| `disk-manager` | `operations/disk-manager` | “Diagnose disk growth and reclaim selected space” | Common skill and Node CLI | Common skill and Node CLI | macOS/Linux collection, private SQLite history, opt-in launchd/systemd user timer; Windows collection unsupported; no automated deletion | Tiny-tree Linux and GNU/BSD fixtures, mocked schedulers and installed-path checks; real scheduling requires separate activation |
| `create-formal-verification-skill` | `engineering/create-formal-verification-skill` | “Model-check this race and leave a verify skill” | Skill (explicit call) | Skill (explicit call) | The chosen verification tool; TLA+ results are read with `statechart` | Pinned upstream copy; the owning suite checks the entry contract and tree digest |
| `dag-it` | `engineering/dag-it` | “Run this parameter sweep as a DAG instead of babysitting it” | Skill | Skill | Python 3.13, `uv` and Dagster (tested 1.13.26); the full sweep, schedules, the daemon as a service and automatic diagnosis stay with the user | Pinned upstream copy; the owning suite checks the entry contract and tree digest and runs the upstream template check |
| `dag-manager` | `workflow/dag-manager` | “Use jstack:dag-manager to coordinate parallel workers and dependency gates” | Explicit-only skill | Explicit-only skill | Python 3.10+ (3.11+ for TOML import); execution of repository-defined probes requires explicit opt-in | Owning suite runs the Python CLI, dependency, rendering and compatibility regressions |
| `statechart` | `engineering/statechart` | “Show this TLA+ bug as a path through states” | Skill (explicit call) | Skill (explicit call) | Node 22.18+, 23.6+, Bun 1.1.5+ or Deno 2+; Java 11+ and TLC 1.7.4 (`TLA2TOOLS`, or a mise install the user approves); Pele for SVG | Pinned upstream copy; the owning suite checks the entry contract and tree digest and runs the 367 upstream tests with TLC |
| `maintain-formal-verification-skill` | `engineering/maintain-formal-verification-skill` | “Is the model still true to the code?” | Skill (explicit call) | Skill (explicit call) | The project's verification tool; TLA+ results are read with `statechart` | Pinned upstream copy; the owning suite checks the entry contract and tree digest |
| `benchmark-checklist` | `engineering/benchmark-checklist` | “Is this 30% speedup real?” | Skill (explicit call) | Skill (explicit call) | The project's own benchmark harness | Adapted from pstack; covered by the owning suite's contracts |
| `how` | `engineering/how` | “How does the hook dispatcher work?” | Skill (explicit call) | Skill (explicit call) | Host parallel tools for large questions | Adapted from pstack; covered by the owning suite's contracts |
| `create-verification-skill` | `workflow/create-verification-skill` | “Make a skill that drives our app to verify features” | Skill (explicit call) | Skill (explicit call) | The app's own launch and drive tools; the user approves the target path | Adapted from pstack; covered by the owning suite's contracts |
| `maintain-verification-skill` | `workflow/maintain-verification-skill` | “Check our verify skill still matches the app” | Skill (explicit call) | Skill (explicit call) | Same as create-verification-skill | Adapted from pstack; covered by the owning suite's contracts |
| `decide` | `workflow/record-decision` | “Write an ADR” | Skill | Skill | None | Covered by the owning suite's contracts and deletion regressions |
| `deck` | `artifacts/slides` | “Create presentation slides” | Skill | Skill | Marp path in the actual SKILL | Covered by the owning suite's contracts and deletion regressions |
| `delegate` | Support: `task-delegation` | “Delegate implementation to Codex” | Conditional support; existing commands/agents retained | Conditional support; no native skill | Codex CLI, valid authentication, and actual tool events; security delegation only adds task evidence field forwarding | Includes security contracts and fixtures; comparison with the previous product is separate |
| `diagram` | `artifacts/svg-diagram` | “Create a Korean diagram” | Skill·`/convert` | Skill | SVG renderer | Covered by the owning suite's contracts and deletion regressions |
| `emoji` | Support: `emoji-policy` | “Remove prohibited emoji” | Conditional support; existing commands/agents retained | Conditional support; no native skill | Registered literal write guard requires host activation/trust; user-request exemption is an agent procedure, not hook-verified | Covered by the owning suite's contracts and deletion regressions |
| `gitrules` | Support: `git-conventions` | “Check Git and PR conventions” | Conditional support; existing commands/agents retained | Conditional support; no native skill | git; optional gh | Covered by the owning suite's contracts and deletion regressions |
| `handdrawn-figures` | Support: `handdrawn-figures` | “Draw a hand-drawn or xkcd-style figure” | Conditional support; routed through the diagram adapter | Conditional support; no native skill | Scratchpad-installed rough.js and opentype.js, plus a user-converted Virgil font | Covered by the owning suite's contracts and deletion regressions |
| `help` | Support: `jstack-help` | “Find the right skill” | Conditional support; existing commands/agents retained | Conditional support; no native skill | None | Covered by the owning suite's contracts and deletion regressions |
| `humanize` | `artifacts/humanize` | “Polish Korean or apply ASD-STE100 technical clarity” | Skill·`/validate` | Skill | Procurement mode requires a requirements file; technical-clarity strict mode requires the official Issue 9 rules and controlled dictionary, while Korean uses a non-compliance principles submode | Covered by the owning suite's contracts and deletion regressions; model quality is measured separately |
| `hwpx` | `artifacts/hwpx-document` | “Create and validate HWPX” | Skill and delivery hook | Skill | Python·HWPX | Covered by the owning suite's contracts and deletion regressions |
| `image` | `artifacts/image-generation` | “Generate or edit images” | Skill | Skill | Host image generation; Gemini requires a separate key | Covered by the owning suite's contracts and deletion regressions |
| `issue-report` | `operations/issue-report` | “Report a jstack malfunction with a redacted issue draft” | Skill·`/report`·Node CLI | Skill and Node CLI | Local state under `~/.jstack/reports`; submission needs `gh` with repository access and explicit `--confirm`; otherwise the draft path is the delivery | Behavior fixtures with temporary homes and a stubbed `gh`; no network in tests |
| `journey-qa` | `workflow/journey-qa` | “Walk the install and onboarding journey as a new team” | Skill | Skill | Python 3.10+, `uv`, `tesseract`, `rsvg-convert`, the DejaVu Sans Mono font and Node.js 18+; terminal steps need `tmux` 3.2+; run mode also needs `ego-browser` or Playwright; real-account login stays with the user | Pinned upstream copy; the owning suite checks the entry contract and tree digest and runs the upstream checks |
| `host-audit` | Support: `host-audit` | “Check my Claude/Codex setup before installing” | Conditional support; `jst host-audit` Node CLI | Conditional support; no native skill; Node CLI | Reads host profiles, plugin folders and settings; changes nothing; `--verify-docs` fetches the cited documentation | Rules file validated against its schema and rule ids; behavior fixtures with temporary homes; no test uses the network |
| `models` | Support: `model-selection` | “Select a model tier” | Conditional support; existing commands/agents retained | Conditional support; no native skill | Models available in the host | Covered by the owning suite's contracts and deletion regressions |
| `office` | `artifacts/office-documents` | “Create DOCX or XLSX” | Skill | Skill | Document backend transition pending; current SKILL still mentions OfficeCLI | Covered by the owning suite's contracts and deletion regressions |
| `plan` | `workflow/plan` | “Write a verifiable plan” | Skill·`/brainstorming`·`/consensus-plan` | Skill | Threat model and task specification linked only for security requests | Includes security contracts and fixtures; comparison with the previous product is separate |
| `proof` | `artifacts/korean-proofread` | “Check spelling and character counts” | Skill·`/validate` | Skill | Optional spelling tool | Covered by the owning suite's contracts and deletion regressions |
| `prune` | `engineering/remove-capability` | “Remove components safely” | Skill | Skill | git | Covered by the owning suite's contracts and deletion regressions |
| `language-runbook` | `engineering/language-runbook` | “Apply this project's coding rules” | Skill | Skill | Routes by the edited file's nearest manifest; user runbooks under `~/.jstack` apply first | Covered by the owning suite's contracts and deletion regressions; rule checks run only where the project enables them |
| `recall` | `operations/session-memory` | “Find previous sessions” | Skill·`/setup-recall` | Skill | Export search needs a configured corpus; native migration supports both hosts with compatible schemas | Covered by the owning suite's contracts and deletion regressions |
| `reframe` | `workflow/reframe` | “Teach me the expert words for this” | Skill | Skill | Opens cited project and paper links to verify term usage | Covered by the owning suite's contracts and deletion regressions |
| `in-your-own-words` | `workflow/in-your-own-words` | “Say back what you think I want” | Skill (explicit call) | Skill (explicit call) | None | Adapted from pstack; covered by the owning suite's contracts and deletion regressions |
| `requirements-interview` | `workflow/requirements-interview` | “Interview me about this change” | Skill·`/interview`·`/grill-me` | Skill | None | Covered by the owning suite's contracts and deletion regressions |
| `research` | `research/research` | “Research primary sources in depth” | Skill | Skill | Network; optional hyperresearch; the opt-in `--needs` check reads only supplied local files and `jst task` state | Covered by the owning suite's contracts and deletion regressions; typed evidence checks add mechanical consistency only, not source completeness or truth |
| `science` | `research/scientific-tools` | “Route to scientific tools” | Skill | Skill | Packages and authentication for each subtool | Covered by the owning suite's contracts and deletion regressions |
| `sdlc` | `workflow/sdlc` | “Use jstack:sdlc for this change” | Explicit-only skill | Explicit-only skill | Git code tasks; native host observations; GitHub CLI for PR readback; selected local-commit or pr-and-ship endpoint | Owning state, compatibility, release and packaging fixtures; model behavior and live provider writes need separate evidence |
| `secrets` | `engineering/credential-response` | “Respond to exposed keys” | Skill | Skill | Optional repository scanner | Covered by the owning suite's contracts and deletion regressions |
| `setup` | `engineering/repository-setup` | “Set up development conventions” | Skill | Skill | Repository-specific tools | Covered by the owning suite's contracts and deletion regressions |
| `tdd` | `workflow/test-driven-development` | “Implement starting with tests” | Skill | Skill | Project test runner | Covered by the owning suite's contracts and deletion regressions |
| `team` | `workflow/parallel-execution` | “Distribute independent scopes in parallel” | Skill | Skill | Host parallel tools and actual tool events | Covered by the owning suite's contracts and deletion regressions |
| `type-adoption` | `engineering/type-adoption` | “Bring strict types to this codebase and keep them enforced” | Skill (explicit call) | Skill (explicit call) | The project's type checker and linters (mypy, Ruff, `tsc`, ESLint); enforcement needs project checks turned on by the user | Covered by the owning suite's contracts and deletion regressions; the ratchet script is tested on fixture reports |
| `ui` | `engineering/web-interface` | “Review accessibility and forms” | Skill | Skill | Optional browser verification | Covered by the owning suite's contracts and deletion regressions |
| `upstream` | `engineering/upstream-maintenance` | “Import external sources” | Skill | Skill | git and original license text | Covered by the owning suite's contracts and deletion regressions |
| `verify` | `workflow/verify` | “Verify completion independently” | Skill and verification agent | Skill | Repository checkers and actual verifier events; stage/oracle binding only for security tasks | Includes security contracts and fixtures; comparison with the previous product is separate |
| `wrapup` | `operations/wrapup` | “개인 일·주간 보고서를 요청한 기간에 맞춰 작성” | Skill | Skill | Optional convenience surface over the shared local work-report core; any workflow may call the core directly | Evidence-separated local bundle; publication receipts are adapter-specific |
| `workspace` | `operations/google-workspace` | “Set up Google Workspace” | Skill·`/init`·`/setup-workspace`·`/gws` | Skill | gws, user approval, and authentication | Covered by the owning suite's contracts and deletion regressions |

Claude Code loads one hooks module per plugin; jstack's is `mods/loader`, which registers each
mod below from its own folder. The `stack-viewer` mod is a function-hook module imported unchanged
from [davila7/claude-code-templates](https://github.com/davila7/claude-code-templates)
(`hosts/claude/mods/stack-viewer/NOTICE`). `/stack` opens a side pane that maps each loaded
skill, subagent, command, hook, MCP server, plugin, setting, memory file and output style
to the scope it comes from, and marks what is shadowed or off. The mod only observes,
needs Claude Code 2.1.287 or later, registers `/stack` under that bare name rather than
`/jstack:stack`, and has no Codex counterpart.

The `spinner-cat` mod draws an ASCII cat beside the working spinner: it runs while the model
streams text and rests in one of five poses while a request or a tool runs. It is off until
`~/.claude/claude-dashboard.local.json` holds `"spinnerCat": true`, which the `dashboard` skill
sets when asked ("고양이 스피너 켜줘"). It draws in the Claude Code terminal only, reads that one
file and nothing else, and has no Codex or Antigravity CLI counterpart. Its token counting and
frame clock are adapted from [taxi-horse](https://github.com/felix980131/taxi-horse) (MIT,
`hosts/claude/mods/spinner-cat/NOTICE`).

Claude Code exposes 36 public commands: `/brainstorming`, `/branch`, `/check-usage`, `/commit`,
`/consensus-plan`, `/convert`, `/daily-wrapup`, `/dashboard-alias`, `/dashboard-repair`, `/dashboard-setup`, `/doctor`, `/grill-me`, `/gws`,
`/claude-profile`, `/migrate-project-sessions`, `/codex-migrate-project-sessions`,
`/claude-project-rename`, `/claude-plugin-ghost-entry-cleanup`, `/init`, `/inspect`, `/install-skill`, `/interview`, `/log`, `/pr`, `/project-checks`, `/reflect`, `/report`, `/setup-recall`, `/setup-workspace`, `/ship`,
`/skills`, `/test-plugin`, `/tidy`, `/validate`, `/weekly-wrapup`, and `/wrap`. `/doctor` reports
status and reduced-capability paths. `/validate` checks artifacts; `/test-plugin`
checks plugin contracts. `/brainstorming` and `/consensus-plan` are thin entries
into the `plan` skill's shaping and consensus references. Codex does not provide
these slash commands; there the two procedures can be reached only through the
explicit routing in `plan`'s body (a `consensus-plan` or `plan --consensus`
request, or an explicit brainstorming or design-shaping request) once `plan` is
loaded. The `plan` description does not name them, so whether a Codex request
reaches `plan` is not verified on a host. `/install-skill` writes a marketplace skill
that `/skills` found into the Claude home as a personal skill. It matches a qualified
namespace exactly, downloads only over https from a named host (the check is by name;
a name that resolves to a private address is not caught), and refuses to replace a
same-named skill with different content unless `--force` is passed. It is Claude Code
only: Codex has no slash commands and no counterpart.

Full frozen-reference checks in `/test-plugin` require a development checkout
because they read Git blobs. Installation caches without `.git` can run runtime
checks, but cannot establish that the full source suite passes.

Packaging checks distinguish actual installation, discovery, delivered-file
comparison, and preservation of user assets. The representative model scenario
uses author to create and place a project-local skill. Direct execution through
an installed entry point does not establish model quality or automatic selection
for every skill. The Codex model execution probe links an installation-cache
entry point as a project skill; native plugin discovery is checked in a separate
process.

`packaging/host_probe.js` checks installation, discovery, and paths.
`packaging/lifecycle_probe.js` checks update, removal, reinstallation, and existing
asset preservation. Neither probe labels these results as successful model
inference. Actual writes to organization services, comprehensive model quality
comparisons, and remote publication are outside this local packaging validation.

Request continuity uses the shared `jst task` interface for code, research and documents.
Both hosts use explicit coordinator calls; automatic capture of every message is not
asserted. See [request continuity](runtime/TASKS.md) for evidence and host limits.

Secret-output protection is **unsupported**. The packaged `secret-guard` hook is an
unregistered candidate: no hook registration (`hooks.json`, `claude-hooks.json`,
`codex-hooks.json`) or dispatcher policy runs it, and jstack does not claim that
environment files or other secrets are protected. An original probe record (Claude
Code 2.1.273 and Codex CLI 0.154.0, 2026-09-16) says a literal environment-file
read was blocked when the candidate ran, but both hosts allowed that read when the
hook was absent, failed, timed out, or returned malformed output, and Codex also
when its hook was untrusted. Those reports are not in this tree and were not
reproduced from it. Against this tree's compiled hook, quote splitting, backslash
splitting, paths an interpreter builds at run time and `.envrc` pass, and so does a
case-variant file name on a case-insensitive file system (the macOS and Windows
default; re-run here on macOS only). The candidate reads only a string
`tool_input.command`, while Codex sends `exec_command` with `cmd`, so registered as
a standalone hook command it would deny every Codex `exec_command` call, including
`ls`, instead of inspecting it; `local_shell` and `container.exec` are not in its
tool list and would pass uninspected. It also denies any shell command that
contains `.env` at a word boundary or followed by a dot, such as
`git add .env.example`, and a search without a path in a working tree of more than
10,000 entries, such as this repository's. No trusted exception approval/consume
anchor is available. These results do not
establish ordinary installed-plugin activation or model behavior. See the hook
contract (`hooks/CONTRACT.md`) for the support boundary.

Review repetition is observed through version 2 `record-review` receipts or explicit
`jst review check|record` calls on a captured request. Both hosts share input/purpose
repeat detection, broad-round counting across edits, and stable blocker tracking.
The advice narrows reviews or requests diagnosis; it never waives required checks,
establishes completion, or claims automatic host tool interception. See
[review termination](skills/public/workflow/verify/references/self-check.md#review-termination).

## Explicit SDLC candidate

`jstack:sdlc` selects autonomous-build revision 1 for one Git code change, with
requirements clarification, durable run state and local-commit or PR-and-ship
endpoints. It is opt-in and does not intercept generic build requests or OMC.
Home run records use schema v2; old writers refuse them. Native host observations
are coordinator-recorded provenance, not authenticated approvals. Runtime and
package fixture evidence does not establish model routing or live remote delivery;
those remain separate host/provider acceptance checks. See `contracts/sdlc.md`.
