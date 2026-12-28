# Changelog

## [Unreleased]

## 0.0.21 — 2026-12-28

### Added

- `humanize` checks prose without an LLM: style rules skip code, quotations and URLs, each finding
  of a rewrite is reported as resolved, remaining, introduced or kept, and `prose_lint.js` lints
  documents or compiles a writing brief. English rules EN-46 to EN-57 are new.
- `web-interface` applies a UX supplement after the Vercel rules: contrast and target size, dialog
  focus, input-method composition, form recovery, reflow, chips and maps.

### Changed

- The content check now rejects a rewrite that changes a unit, sign, URL, code span, CLI flag or
  identifier, and flags English negation changes.

## 0.0.20 — 2026-12-24

### Changed

- `parallel-execution` is now a public skill in every host's listing, so requests such as
  "병렬로" or "팀으로" select it; before, only `plan`, `second-opinion` and
  `test-driven-development` reached it. An explicit request for agents starts them;
  otherwise it asks first whether one agent is enough. It then picks one of six shapes with
  ordered questions and announces a change of shape.
- Agent teams and subagents are no longer a mode to choose first. Each stage states whether
  agents only return results (the default) or exchange findings, and one orchestrator
  template replaces three. Codex and Antigravity read the same shape guide.

### Fixed

- The team guides and the `humanize` review phase no longer call `TeamCreate` and
  `TeamDelete`, which Claude Code removed in 2.1.178. The two humanize reviewers start as
  independent agents and never see each other's output.

## 0.0.19 — 2026-12-22

### Added

- Project checks can be turned on for every worktree of a clone with
  `choose configured --scope repository`. A worktree without its own decision follows it;
  a decision made in a worktree still wins there. The choice stays local to the clone.
- An approved `.jstack/project.json` declares project commands the hooks run besides the
  ecosystem checkers: each names its argv (with an optional `{files}`), the globs that select
  it and whether it runs after an edit, at a commit, or both. A path such a check covers is no
  longer reported as a missing manifest. `configured` approves the file's current content;
  after a change its declared checks do not run until it is approved again. A commit after
  the approved file was changed, broken or deleted says so and names the approved checks.
- `.jstack/project.json` can set `unavailable: deny`, so a missing checker or a timeout blocks
  the commit instead of staying unknown. An approved `deny` cannot be relaxed by editing the
  file: the commit is blocked until the new content is approved. It also sets `timeoutSeconds` (default 60) for every check.
- `status --checks` lists what runs after an edit and at a commit for the tracked files,
  whether each checker can be found, and the remaining gaps. It runs no checker.
- The lint setup guide covers strict type checkers (mypy `strict` and `disallow_any_*`,
  Ruff `ANN401`, `TID251`, `PGH003`, `PGH004`, typed ESLint) and requires rules to live in
  the configuration the hook reads rather than in CI-only flags.

- New `type-adoption` skill, started by name, for bringing strict types to a loosely typed codebase: measure a
  baseline, ratchet it to zero without changing behavior, generate boundary contracts, prove
  each check with a mutation, then hand enforcement to project checks and CI. It ships
  starter configurations for mypy, Ruff, typed ESLint and `.jstack/project.json`, and
  `type_ratchet.js`, which fails when suppressions or type errors grow and refuses the output
  of a checker that did not finish (`--exit-code` tells a clean run from a crash).

### Changed

- A missing checker's unknown result now names the usual fix (the project's `.venv`, the
  subproject's `node_modules`). A declared command may name its executable by path.

### Fixed

- Biome no longer reports a failure for a changed file that the project's Biome configuration
  ignores.
- On Windows, an edited file named through a short 8.3 path is recognized as part of the
  project, so the checks after an edit run for it.

## 0.0.18 — 2026-12-21

### Added

- In a project where checks are turned on, the Python type checker the project configures
  (mypy, Pyright or ty) now also runs right after an edit, independently of Ruff. Only the
  errors that edit added are reported, including errors in callers that were not touched.
  They are compared with a snapshot taken before the first edit, kept per commit and
  configuration in `type-checks.json` beside the project decision; an error that only moved,
  or existed before and came back after an undo, is not reported. A checker that does not
  finish within 5 s (`JSTACK_TYPECHECK_BUDGET_MS`), is missing, or whose output cannot be read
  is reported once as unknown, never as a pass, and waits for the commit, which still runs the
  full check. On three open-source projects (24, 108 and 273 files) the hook reported every
  new error a full run found and none it did not; edits took 0.07 to 0.5 s with ty, 0.26 to
  3.9 s with mypy and 1.8 to 33 s with Pyright (too slow beyond small projects). mypy uses its
  own cache, not its daemon, whose results differ from a full run.

### Changed

- A project whose `mypy` configuration names `files`, `packages` or `modules` is now checked
  without the `.` path, so the project's own targets apply at the commit as well.

## 0.0.17 — 2026-12-21

### Changed

- Project checks now run right after an edit in a project where they are turned on, not only
  at `git commit`. Only checkers that look at the changed files run then: Ruff, Biome or
  ESLint on the files, and `go vet` or golangci-lint on the changed Go packages. Each took
  about a second or less on real projects. A `scripts.lint` that runs the whole repository,
  type checking and Clippy still wait for the commit. Findings reach the model as
  diagnostics after the edit; a missing tool or timeout is reported as unknown, never as a
  pass. Each after-edit run adds one line of timing and outcome to `edit-checks.jsonl`
  beside the project decision.

### Added

- dag-manager records the answers a user gives to a question as a decision log. `wbs.py decide`
  writes one entry (question, chosen option, comment, the cards it affects) to
  `meta.user_decisions`. A named question, delivery request, expected revision, and exact
  `--resolves NODE=WAIT_ID` binding are required to clear a decision wait. The record keeps
  the removed wait as evidence, and a replay of the same delivery returns its original
  decision without removing a newer wait. Unknown targets, ambiguous option keys, stale
  revisions, or conflicting request payloads are rejected without changing the file.
  Decision wait IDs cannot be reused after replacement or removal.
  `--supersedes` and `--withdraw` append explicit response history; they do not restore
  waits, grant or revoke approval, or change execution state. Revisions retain affected
  cards from the previous response. `WBS.md` section 6, a "결정 기록" section in `WBS.html`, and a
  "결정" row in an affected card's detail panel show it. View rule L1 and the section table
  in `view-design.md` describe it, including superseded and withdrawn answers.

- At a commit, project checks also run the Python type checker the project already
  configures: mypy, Pyright or ty, the nearest configuration first and only one. Python
  checkers are found in the project's `.venv` before `PATH`, so a Ruff installed only in
  the virtual environment is no longer reported as missing.

- dag-manager records whether the user understood each done card. `wbs.py learn` stores one
  multiple-choice check and the user's summary on the card (`learn`): what and why, with an
  optional "when to choose differently", each kept as the user's own words and a polished
  sentence. A card can be skipped without a reason and restored. Seven days after a check
  (`meta.learn_recheck_days`) the card is due for one more question; a wrong answer keeps the
  re-explanation. `meta.learn_mode` sets when the orchestrator asks: `card`, `wave`, `manual`
  (default) or `off`. The records never block ready cards, gates or `advance` (#98).
  `WBS.html` shows an "이해 확인" section under the Gantt with the four state counts and the
  cards to check, and a card's detail panel shows its check and summary next to the user's own
  words. `WBS.md` adds the same table as section 7. Both disappear when the mode is `off`.

## 0.0.16 — 2026-12-17

### Fixed

- dag-manager's "먼저 풀어야 할 막힘" list no longer says a blocker opens a card that would
  still wait. "풀리면 → <cards>" now names only the cards a blocker would make startable, by the
  same rule as `wbs.py unblocks`. A card that would still wait is listed with what remains:
  another blocked predecessor, its own wait, or an exclusive resource a running card holds.
  Whether a blocker holds a card up follows the `ready` rule. A `merge-gate` edge gates only a
  task's finish, but a gate needs every predecessor finished, so a blocker before a gate is
  listed. A card that already started is not listed. Waits that started on the same day are
  ordered by the time in `waits_on.since`, oldest first. On a real 47-leaf plan with nothing
  startable the list now has 2 cards, down from 3. The cards those 2 hold up also wait for a
  shared preview server that the running card holds.
- The lane board's detail panel names the work a card frees by the same rule. It used to name
  every successor whose other predecessors had finished, even one that still waited for a
  resource.
- In `status --json`, `unblock` rows keep `next`, which lists every successor
  the card holds back. They add `opens` and `held`. A new `frees` maps each unfinished card to
  what finishing it makes startable. These lists come from direct successors and held resources
  instead of a full `ready` pass per blocked card. On a 201-leaf plan with 50 blocked cards,
  `status --json` took 0.74 s with that pass and takes 0.13 s now, about the same as with no
  blocked cards.
- A finished card on the lane board with a long id still shows part of its title. The id takes
  at most 40% of the line and ends in "…" past that.


## 0.0.15 — 2026-12-16

### Added

- dag-manager's progress board now says what to clear when nothing can start. When no card is
  ready, the empty "지금 착수할 일" line is followed by "먼저 풀어야 할 막힘": the blocked and failed
  cards that hold up unfinished work. Held cards come last; the rest are ordered by the longest
  chain each one holds up, then by the longest wait. Each item shows its wait reason and the days
  it has waited, what it waits for, and "풀리면 → <next cards>". On a real 47-leaf plan with
  nothing startable, it lists the 3 of 11 blocked cards that would open the next work. The rest
  stay in the Gantt.
- The Gantt status cell on the board says how long a card has waited and for what. The reason
  label gets "· N일째" (whole KST days since `waits_on.since`, or "오늘부터" on the first day).
  A faint line under it gives `waits_on.what`, clamped to two lines with the full text in its
  tooltip. `status --json` reports the same values as `wait_days` and `unblock`.

### Changed

- `dag-manager`'s lane board folds finished work it does not need to show in full. Indirect
  prerequisites fold into one "간접 선행 n" line under the direct prerequisite they lead to, and
  finished work that unlocks nothing left folds into one "단독 완료 n" line, so a lane with no
  work left shrinks to its header. Clicking a line, or Enter or Space on it, opens and closes it in
  place; picking a folded card on the board or in the detail panel opens its line. Finished cards
  take one line, a long title ending in "…" with the whole title in the tooltip. "Active only"
  still hides these lines. On a 54-leaf project plan the board went from 2,978 px to 1,878 px tall.

## 0.0.14 — 2026-12-16

### Added

- The spinner cat, a Claude Code mod (`hosts/claude/mods/spinner-cat`) that draws an ASCII cat
  beside the working spinner. It runs while the model streams text, faster as more text
  streams, and while a request or a tool runs it loafs, stretches, grooms, pounces or rolls
  over. It is off by default: asking "turn on the spinner cat" (고양이 스피너 켜줘) has the
  `dashboard` skill set `"spinnerCat": true` in `~/.claude/claude-dashboard.local.json`, and
  the change shows the next time the spinner is drawn. It draws in the Claude Code terminal only. The
  token counting and the frame clock are adapted from taxi-horse (MIT); the art is jstack's.

### Changed

- Claude Code's one hooks module is now `mods/loader`, which registers each mod jstack ships
  (`stack-viewer`, unchanged, and `spinner-cat`) from its own folder. `/dashboard-setup`
  keeps the `spinnerCat` key when it rewrites the dashboard config.

### Fixed

- The contract runner copies the frozen reference blobs through a temporary file and bounds each
  git call of that step at 60 seconds, so a git that never answers fails the run with its name
  instead of stalling it. One run had waited 54 minutes on `git hash-object --stdin`; its cause
  is not known.
- A test keeps the `--help` text's host roots and catalog hosts in step with the code.
- The contract suite runner no longer blocks its own event loop while its meta-checks run.

## 0.0.13 — 2026-12-15

### Added

- A Korean README (`README.ko.md`) that translates `README.md` section by section, linked
  from the top of `README.md`; a Node test fails when its headings or code blocks drift from
  the English README.
- A Korean skill map (`docs/images/skill-map.ko.svg`) for `README.ko.md`, generated by the
  same renderer with `--lang ko`; `--check` and the Node test cover both figures.
- A required `labelKo` field on every `contracts/skill-catalog.json` entry: the Korean
  counterpart of `label`, at most 12 em wide and unique within its category, validated when
  the catalog loads.
- A README skill map (`docs/images/skill-map.svg`) showing every catalog skill by
  category, generated from `contracts/skill-catalog.json` by `scripts/render_skill_map.ts`;
  each skill appears with its short label in reading order, and a Node test fails when the
  committed figure no longer matches the catalog.
- A required `label` field on every `contracts/skill-catalog.json` entry: a short title,
  at most 34 characters and unique within its category, validated when the catalog loads.
- The `in-your-own-words` workflow skill, adapted from pstack (MIT): called explicitly as
  `/jstack:in-your-own-words`, it plays back the user's goal, problem and success check in
  its own words before work starts, asks no questions, and ends by inviting a correction.
- The `language-runbook` engineering skill, invoked automatically: it picks per-stack coding
  runbooks from the nearest manifest above the edited file (Java with Spring, Python with
  FastAPI, Rust, C, TypeScript, React), stops when no stack matches, and applies the user's
  runbooks under `~/.jstack/runbooks/` and `~/.jstack/profiles/<name>/runbooks/` before the
  bundled ones. Each new rule names a lint ID, compiler flag, test or search and a primary source.
  The Rust and C runbooks keep only rules about judgment while writing code; their lint and
  compiler-flag rules live in the lint setup reference (next entry).
- Rust and C sections in `repository-setup`'s lint setup reference: Clippy and Cargo settings
  (from `rust.no-unwrap-in-lib`, `rust.safety-comment`, `rust.lints-deny`,
  `rust.checked-conversions`, `rust.no-discard-must-use`) and compiler flags, sanitizers and
  clang-tidy checks (from `c.warnings-as-errors`, `c.signed-overflow-precheck`,
  `c.literal-format`, `c.realloc-temporary`, `c.check-library-errors`).

### Removed

- The `typescript-best-practices` and `react-performance` skills and the `react` lookup alias.
  Their content moved unchanged into `language-runbook`: TypeScript to
  `skills/public/engineering/language-runbook/runbooks/typescript.md` and
  `skills/public/engineering/language-runbook/references/typescript-patterns.md`; React to
  `skills/public/engineering/language-runbook/runbooks/react.md`,
  `skills/public/engineering/language-runbook/references/react-applying.md` and the 78 Vercel
  rules in `skills/public/engineering/language-runbook/rules/`. `/jstack:typescript-best-practices` and
  `/jstack:react-performance` no longer exist.

### Fixed

- The model checker no longer reports product, tool and repository names that share a model
  prefix (`claude-code`, `gemini-cli`, `owner/claude-skills`) as unknown models. A bare name
  the database does not list and that has no version digit is skipped; listed names and names
  given through a model setting or flag are judged as before.

### Changed

- The README skill map uses three wider columns instead of four, so that at the README width
  of 880 px skill names render at 12 px or more, labels at 13 px and card titles at 15 px;
  README images link to the full-size SVG.
- `requirements-interview` restates the goal and problem in two or three sentences before the
  first question, states what the evidence already answers instead of asking it, shrinks or
  skips the restatement for a specific request or a resume, and in grill mode ends it by
  naming the assumptions to attack. Idea from pstack's `in-your-own-words` (MIT); no text copied.

## 0.0.12 — 2026-12-15

### Added

- `dag-manager`'s `WBS.html` has two views behind a menu in a dark green page header: 진행 보드 (a
  large title with the goal and plan time, summary cards, "지금 착수할 일" and the Gantt) and DAG·상세
  (the lane board with its detail panel, the tree and the alerts). "지금 착수할 일" lists startable
  cards and gates that can be raised, those not waiting on anything first, then by wave, each
  with its group, wave, owner and anything it still waits for; clicking one opens DAG·상세 with
  that card selected. `#dag` in the address opens DAG·상세, and a page framed by a project board
  that has its own menu opens DAG·상세 without the header.

### Changed

- `dag-manager` ranks startable cards by the longest remaining chain of unfinished cards each one
  releases, then by the earlier wave (stored `plan_wave`, else the computed display wave), then by
  the previous topological and WBS order; cards with a recorded wait stay last. `ready`, `status`,
  `WBS.md` and "지금 착수할 일" use this order. Only the order changes: `ready` still prints one ID
  per line; the chain length is in `ready --chain`, `ready --json` (`ready_chain`), `status` and the
  views. Waves stay a display plan and do not gate dispatch (#68).
- `dag-manager`'s `WBS.html` DAG panel is a lane board: one horizontal lane per top-level WBS
  group (top-level tasks outside a group share one lane), columns from finished prerequisites
  through every wave (empty waves included). A chain of work runs along one row on straight
  lines; other lines bend at most once in a column gap, never pass behind a card and get their
  own track. Blocked and failed cards stay in the flow, one column after their latest unfinished
  predecessor or in a "Wave k 전" column just before the work waiting on them, and the lines they
  hold up are drawn in the blocked colour. Finished prerequisites are green cards grouped by the
  cards they unlock, each shown once per lane, with indirect ones indented, standalone ones
  listed apart and those unlocking another group's cards joined to them by a faint line; the
  board opens on the full view, and "active only" keeps the direct ones. Cards show what they
  wait for and the cards they depend on in other groups, never cut titles (text is measured in
  the browser, so any script fits) and are compact (160 to 244 px wide) so more waves fit on
  screen; a stalled `wip` card adds a "정체 Nh" tag left of its status badge, and failed cards
  carry no extra mark beyond their status badge. The board
  redraws when its width changes. The header row and the WBS column stay put while scrolling,
  and the empty board can be dragged. Clicking a card keeps it selected on a second click and
  opens a docked detail panel (state summary, the flow before and after it, acceptance, notes,
  evidence) while the board narrows so nothing is covered; the selected card has an indigo
  border, glow and tint. After a click on the board, arrow keys move the view: left and right a
  column, up and down a lane, leaving the selection as it is. Tree rows select without moving
  the page. `view-design.md` rules D1 to D17 and the page-script tests describe the new panel;
  the hold band and the edgeless grid are gone.
- `dag-manager`'s `WBS.html` has at most five summary cards: progress, startable, in progress,
  awaiting approval (only when some) and blocked work (only when some). Each card shows one big
  number with faint lines below: the in-progress card adds a red "정체 의심 N" line for stalled
  `wip` work and an "영역 겹침 N" line for code-area clashes, and the blocked-work total (blocked
  and failed cards) lists its reasons on one line ("결정 2 · 일정 3") and star waits below.
  Lines and reasons with a zero count are left out. Cards wrap rather than stretch, and labels
  never break inside a word.
- `dag-manager`'s `WBS.html` marks a stalled `wip` card with a "정체 Nh" tag left of its DAG
  status badge and lists it in the alerts at the bottom. The Gantt and tree stall marks and the
  red stalled-card border are gone; Gantt bars keep the idle hours in their tooltip.
- `dag-manager`'s `WBS.html` text is one step larger throughout (board, detail panel, Gantt,
  tree and notes), and the summary cards at the top show their numbers at 30 px with bolder
  labels; the progress card keeps its percentage on the same line in smaller type.
- `dag-manager` names why a blocked card waits: held on purpose, a decision, a schedule, code
  from elsewhere, or nothing recorded. The DAG badge, lane head, detail panel, tree, Gantt and
  `WBS.md` use that name, and the blocked-work summary card counts each reason. The gate
  label becomes "승인 대기" and the Gantt hold column "Wave 미배정", so neither collides with a wait
  reason.

- The model version check's database is refreshed to
  2026-12-15 provider documentation, with source URLs in its header. New current models:
  `claude-sonnet-5-5`, `claude-haiku-5-5`, `claude-fable-5-2`, `gpt-6.3-astra`,
  `gpt-6.2-sol`, `gpt-6.1-terra`, `gemini-4-carbon`, `gemini-4-neon`, `gemini-4-hydrogen`,
  `gemini-nano-banana-3`, `gemini-nano-banana-2.1`, `qwen4-max`, `kimi-k3.1-pro` and
  `glm-5.4`. By maintainer decision, every Claude model below `claude-opus-5-5`,
  `claude-sonnet-5-5`, `claude-haiku-5-5` and `claude-fable-5-2`, every GPT 5.x and
  earlier model, `gpt-6.2-astra` and lower Astra, `gpt-6.1-sol` and lower Sol, and every
  Gemini 3.8 and earlier model (including the whole 3.8 and 3.1 lines) is now deprecated
  and blocked, with patterns for their dated and variant ids. Provider retirements are
  applied: `gemini-4-argon`, the Kimi K2 series, and OpenAI's announced shutdowns. The
  check now reads Kimi ids with a suffix such as `kimi-k3.1-pro`. Gemini models after 3.8
  use the new naming (`gemini-4-<line>` and product names such as `gemini-nano-banana-<n>`,
  `gemini-embedding-<n>`, `gemini-omni-<v>-flash`, `gemini-transcribe-<n>`); those are
  current, the old `gemini-<major.minor>-…` names are deprecated, and the old-name
  patterns do not match the new names. One exception: exactly `gemini-3.8-flash-tts` stays
  current for TTS and is the replacement for the other retired Gemini TTS ids; its dated or
  suffixed variants are still deprecated. `kimi-k3`, `qwen3.8-max` and `glm-5.3` are older
  but still active, so they stay current and pass; the database records their successor.
  OpenAI speech models from the docs are current (`gpt-transcribe`, `gpt-live-transcribe`,
  `gpt-realtime-whisper`, `gpt-realtime-2.1`, `gpt-realtime-2.1-mini`, `gpt-realtime-translate`,
  `gpt-live-1.1`, `gpt-audio-1.5`), and retired 4o speech, transcription, realtime, TTS and
  Whisper ids name the replacement the docs give for the same use.

## 0.0.11 — 2026-12-08

### Added

- `dag-manager` stores a wave plan. `plan` lays the remaining open cards out in waves of
  at most N cards (Coffman-Graham layering, default width 5) and never moves an existing
  assignment; `advance` raises `meta.current_wave` only when no unstarted card sits at or
  before it and exits 5 otherwise; `validate` checks that no unstarted card is before the
  current wave, that predecessors sit in earlier waves, and that every open card has a
  wave. New optional fields: `plan_wave` on a leaf and `meta.current_wave`.
- `WBS.html` shows a "WBS" staircase Gantt after the DAG (rows in WBS order, one column
  per wave, finished work hidden by default) and `WBS.md` an equivalent table. The DAG puts
  finished predecessors in their own column, blocked cards in a separate hold band, the
  current wave marked, an invariant status box on top and a synced top scrollbar.
- Views mark `wip` cards that `stale` would flag (same 2-hour default) on the DAG card,
  the Gantt row, the KPI row and the alerts. `render` accepts `--stale-hours` and `--now`.
- `update --plan-wave N` and `--clear-plan-wave` place a card by hand.
- `skills/public/workflow/dag-manager/references/view-design.md` records the approved `WBS.html` design as checkable
  rules (section order, labels, status colours, DAG and Gantt structure). The tables in it
  are read by `test_wbs.py` and compared with `STATUS_STYLE`, `ACCENT` and `UI_TEXT` in
  `render_views.py`, which are now the single source of the colours and labels; the page
  script is run against a DOM stub to check the DAG layout.
- A synthetic before/after sample of a half-finished WBS under
  `skills/dag-manager/guide/wave-plan/`, with screenshots.

### Changed

- Tree-table status badges say "결정 대기" instead of "결정/승인 대기" and the Mermaid classes in
  `WBS.md` use the shared colour table, with `blocked` and `failed` as separate classes.
- A file without a stored plan no longer shows one flat Wave 0: `render` and `status` lay the
  open cards out in memory with the same width-5 layering `plan` uses (nothing is written; the
  box says "계획 미저장 · 화면용 배치(폭 5)" and I1 to I3 stay off). Stored `plan_wave` values
  always win and a partly stored plan keeps I3 for the cards that only have a computed wave.
  `status --json` keeps `wave_of` and `waves` as the structural depth over all predecessors
  (the critical path uses it) and adds the displayed waves under `plan`.
- `WBS.html` sections are reordered: KPIs, DAG (open), WBS Gantt, tree, then the axis box
  and the alerts at the bottom. `WBS.md` gains a Wave table and a Gantt section, so the
  tree and the resource sections are numbered 4 and 5.

## 0.0.10 — 2026-12-08

### Added

- Hooks strongly recommend lint rules fitted to the project when a code file has none,
  when existing rules are not run by the project check, or when checks are off. The
  recommendation appears once per session and never writes configuration, installs
  tools or turns checks on.
- `project-checks advice off` and `advice on` silence or restore only the
  recommendation; the check decision is unchanged.
- `repository-setup` gains a lint rule setup procedure.

### Changed

- A configured Go project with a golangci configuration now runs `golangci-lint run`
  instead of `go vet`, so existing violations of those rules can block a commit. Where
  `golangci-lint` is not installed, `go vet` runs and the result says the project rules
  were not checked.

## 0.0.9 — 2026-12-07

### Added

- Add the `tex-beamer-minimal-serif` design pack to `slides`: all-serif, one-hue XeLaTeX
  Beamer decks with a starter template and a build-and-verify script that reports a
  missing tool as unmeasured instead of passing.

### Fixed

- Allow a fresh Antigravity CLI install and a managed update while sessions are open.

## 0.0.8 — 2026-12-03

### Added

- Add native Antigravity CLI installation, skill discovery and hooks.
- Display Antigravity usage windows in the dashboard and status line.

## 0.0.7 — 2026-12-03

### Added

- Ship the Korean `dag-manager` guide, sample DAG and WBS, and runnable sample
  with the installed workflow.

## 0.0.6 — 2026-12-03

### Added

- `dag-manager` coordinates parallel work with a versioned WBS, typed
  dependency gates, and completion evidence. It generates Markdown and HTML
  views and is available by explicit invocation in Claude Code and Codex.

## 0.0.5 — 2026-12-02

### Added

- The `verify` skill ships a browser UI checks reference: run the real
  application, read console and network errors, check two viewport widths and
  input states, reload for persistence, and compare screenshots taken after the
  last edit.

### Changed

- The PR label policy lives at `.github/pr-policy.json`, a host-neutral location.
  A `.claude/pr-policy.json` stays supported while the new file is absent.

## 0.0.4 — 2026-11-30

### Added

- The `handdrawn-figures` support body ships hand-drawn (rough.js/Virgil) SVG
  figures and xkcd-style measurement charts, routed through the `diagram`
  adapter: requests for a hand-drawn, sketch, or xkcd look load it instead of
  the structured geometry path. The adapter's trigger words cover 손그림 and
  xkcd. The body renders through rough.js with Virgil glyph outlines, keeps
  the zero-warning geometry discipline, and instructs scratchpad installation
  of its optional npm dependencies.
- The `slides` skill ships an academic beamer design pack with a starter
  template.


## 0.0.3 — 2026-11-28

### Added

- The `deck` skill ships 60 PPT and 10 HTML presentation-deck design packs
  synchronized to design-diversity v5, including Korean ministry and corporate
  IR mirror specifications; `web-interface` ships the upstream-curated 30 web
  packs. `deck` gains the `deck-*` production path: hand-authored single-file
  HTML decks with staged builds, presenter view, and print export.

### Changed

- Every shared design-pack specification is rewritten to the upstream v5
  density: signature motifs, absolute layout values, anti-generic-copy data
  rules, and pre-delivery checklists. The specifications stand alone as build
  instructions; template binaries are not imported.

### Removed

- The 18 web design packs that upstream dropped in its 50-to-30 curation.


## 0.0.2 — 2026-11-26

### Added

- The `reframe` workflow skill: teaches the expert words for what you are
  building, ranks 8 to 12 terms by how much each would change what gets built
  with one link-checked citation each, borrows terms from neighboring fields,
  and rewrites the request. Adapted from pstack (MIT); boundaries against
  `requirements-interview` and `plan` are explicit.
- The `stack-viewer` Claude Code mod: `/stack` opens a side pane that maps every
  component the session loads to the scope it comes from. It is imported unchanged
  from davila7/claude-code-templates (MIT) and loads through `hooks/claude-hooks.json`.
  Its upstream tests that need no engine harness run under Node in CI; all of them run
  in the engine harness at release.
- The build carries Claude Code function-hook modules from `hosts/claude/mods/` without
  compiling them. It refuses more than one module, a module that is not the entry point
  its mod declares, and modules in a hook file that Codex reads.
- `image-generation` has an optional openai path through the OpenAI CLI for controls
  the Codex path lacks, such as `xhigh` and `max` quality tiers or an exact size. Its
  images are billed to the API key rather than a subscription, so each run needs the
  user's approval of the model, quality, size, count, and an estimated cost.
- `research` gains an opt-in check for exhaustive and numeric requests:
  `coverage_matrix.js --needs FILE (--task ID | --req FILE)`. Typed information needs
  (`enumerate`, `count`, `compute` as an exact sum, `lookup`; `compare` and `judge` stay
  manual) bind to current requirement IDs and revisions from `jst task` (or to the
  current requirements file), check quotes against hash-checked source bytes and a
  declared line boundary, recompute sums with exact decimals, and require each item and
  value on its own report row. Missing or empty evidence, stale sources, revised or
  withdrawn requirements, changed constraints and an empty `--cover` set cannot pass,
  and a pass means mechanical consistency only. Adapted in idea from qera4mgln (MIT,
  see the research NOTICE). Without `--needs` the command is unchanged.
- `evals/regression/research-evidence-needs` is an added eval fixture for that check: an
  exhaustive list over a supplied log, a withdrawn amendment, and no whole-population
  claim. It is a case definition, not a measured quality result.
- Linux disk-manager status, explicit category scans and SQLite snapshot/history/diff
  with narrow XDG cache defaults, sequential one-filesystem du, shared collection
  locking, total deadlines and honest partial/unknown results.
- Opt-in systemd user timers alongside macOS launchd, with delayed first collection,
  no boot/catch-up scan, resource controls and no root/cron fallback.

### Changed

- `image-generation` treats nanobanana as a paid path too: each run needs the same
  approval as the openai path. The skill carries a dated price snapshot for all three
  paths and checks that it names the Gemini model the script calls.
- macOS `jst disk scan` output gains `schemaVersion` 2, `skipped`, `complete`,
  `enumerationComplete`, `elapsedMs` and `deadlineMs`; `totalChildren` is null
  when enumeration is incomplete, and an older scan cache is replaced by one fresh
  scan. A fresh scan now takes `snapshot.lock`, so it refuses to run beside a
  snapshot; cached reads take no lock. macOS scan still exits 0 for an incomplete
  result; only Linux exits 1.
- macOS `jst disk snapshot` output gains `runTimeoutSeconds`, null unless the
  profile sets a total collection deadline; without one, macOS keeps only the
  per-category `snapshotTimeoutSeconds` limit as before.

### Fixed

- `CAPABILITIES.md` counts the 35 public commands it lists; it said 36.
- The nanobanana path called a Gemini preview model that Google shut down on
  2026-06-25. It now calls `gemini-nano-banana-2.1` and no longer offers the `512px`
  size, which that model does not support.
- The nanobanana script wrote the API's JPEG bytes under a `.png` name. It now
  re-encodes the image to the format the output extension names. Before it sends the
  billed request, it rejects extensions other than `.png`, `.jpg`, `.jpeg`, and
  `.webp`, and a directory that does not exist.
- The nanobanana key lookup never read the working directory's `.env` and let the
  home file win, the reverse of what the skill said. It now takes the first key from
  the shell environment, the working directory's `.env`, then
  `~/.claude/.env.nanobanana`, and the probe reports the same source.
- Emoji write blocks now identify the support procedure with a JSON-quoted
  absolute path, including relocated installations and unrelated working
  directories, and name an existing file when the skill catalog is missing or
  malformed. The dispatcher prefilter now loads only the import-free emoji
  pattern module. The conditional support description no longer advertises native
  triggers; the user-request procedure and literal hook enforcement are unchanged.

## 0.0.1 — 2026-10-22

The first jstack release.

### Added

- One source tree that builds a single package for Claude Code and Codex: the
  `jstack` plugin and marketplace, skills called as `jstack:<skill>`
  (`/jstack:<command>` in Claude Code), and the `jst` command-line tool. User state
  lives in `~/.jstack` and project state in `.jstack/`; environment variables use
  the `JSTACK_` prefix.
- An MIT license for original jstack material. Imported material keeps its own
  terms, listed in `NOTICE.md` and in each owning directory.
- Attribution for `hwpx-document`, which started from the `hwpx-skill` plugin by
  stevechoi0222.
