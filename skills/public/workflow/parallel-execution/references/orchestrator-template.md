# Orchestrator Skill Template

An orchestrator is a top-level Claude Code skill that coordinates several agents.
Choose the shape and each stage's communication in `agent-design-patterns.md`
first. There is one template: a stage that needs exchange adds communication rules,
and nothing else changes.

## Template

```markdown
---
name: {domain}-orchestrator
description: "Coordinates {domain} agents. {initial-run keywords}. You must also use this skill for follow-up requests to revise {domain} results, rerun part of the work, update, supplement, run again, or improve earlier results."
---

# {Domain} Orchestrator

An integrated skill that coordinates {domain} agents to produce {final deliverable}.

## Shape

{pipeline | fan-out/fan-in | expert pool | producer-reviewer | supervisor | hierarchical delegation}, because {reason}.

| Phase | Communication | Reason |
|-------|---------------|--------|
| Phase 2 (parallel collection) | Return only | Each source is collected independently |
| Phase 3 (reconciliation) | Exchange during work | Conflicting data requires discussion |
| Phase 4 (independent validation) | Return only | One QA agent performs an objective validation |

## Agent Roster

| Agent | subagent_type | Role | Skill | Output |
|-------|---------------|------|-------|--------|
| {agent-1} | {custom or built-in} | {role} | {skill} | {output-file} |
| {agent-2} | {custom or built-in} | {role} | {skill} | {output-file} |

## Workflow

### Phase 0: Inspect Context (Support Follow-up Work)

Check whether an existing deliverable is present, then choose the run type:

1. Check whether the `_workspace/` directory exists.
2. Choose the run type:
   - **No `_workspace/`** → Initial run. Continue to Phase 1.
   - **`_workspace/` exists and the user requests a partial revision** → Partial rerun. Invoke only the affected agent and overwrite only the deliverable being revised.
   - **`_workspace/` exists and the user provides new input** → New run. Move the existing `_workspace/` to `_workspace_{YYYYMMDD_HHMMSS}/`, then continue to Phase 1.
3. For a partial rerun, include the path to the previous deliverable in the agent prompt. Instruct the agent to read the existing result and apply the feedback.

### Phase 1: Prepare
1. Analyze the user input — {what to identify}.
2. Create a new `_workspace/` in the working directory.
3. Save the input data under `_workspace/00_input/`.

### Phase 2: Run in Parallel
Start every independent agent in a single message:
```
Agent(name: "{agent-1}", subagent_type: "{type}", model: "{selected-model}", run_in_background: true, prompt: "{brief}")
Agent(name: "{agent-2}", subagent_type: "{type}", model: "{selected-model}", run_in_background: true, prompt: "{brief}")
```

| Agent | Input | Output |
|-------|-------|--------|
| {agent-1} | {source} | `_workspace/{phase}_{agent}_{artifact}.md` |
| {agent-2} | {source} | `_workspace/{phase}_{agent}_{artifact}.md` |

> Five to six tasks per agent is an appropriate load. Start dependent work only after its input exists.

### Phase 3: Reconcile
1. Wait for every agent's result. Read each deliverable from `_workspace/`.
2. Apply the communication rules for an exchange stage:
   - {agent-1} sends {what information} to {agent-2} with `SendMessage`, one recipient per message.
   - If agents cannot message each other in this session, the orchestrator passes the conflicting findings to each of them in a second round.
3. Produce the integrated file at `_workspace/03_integrated.md`.

### Phase 4: Validate
Give the integrated file and the original input to one agent that produced neither, and have it write a validation report.

### Phase 5: Clean Up
1. Confirm that no started agent is still running. Ask one that is no longer needed to stop.
2. Preserve the `_workspace/` directory. Do not delete intermediate deliverables; they are required for later verification and an audit trail.
3. Report a summary of the result to the user.

## Data Flow

```
[Orchestrator] → Agent × N → artifact-1.md, artifact-2.md
                                   └── Read ──┘
                                        ↓
                          [Orchestrator: integration]
                                        ↓
                               Final deliverable
```

## Error Handling

| Situation | Strategy |
|-----------|----------|
| One agent fails or stops | Retry once with the missing evidence named. If it fails again, record the gap; a missing required review blocks completion |
| A majority of agents fail | Inform the user and ask whether to continue |
| Timeout | Stop unfinished agents and report partial results as partial |
| Data conflicts between agents | Preserve both versions and identify their sources; do not delete either version |
| An agent goes quiet | Judge it by its files and output, not its last status message |

## Test Scenarios

### Normal Flow
1. The user provides {input}.
2. Phase 1 produces {analysis result}.
3. Phase 2 starts {N} agents and each writes its file.
4. Phases 3 and 4 integrate and validate the deliverables.
5. Expected result: `{output-path}/{filename}` exists.

### Error Flow
1. In Phase 2, {agent-2} stops because of an error.
2. The orchestrator retries it once with the missing evidence named.
3. If the retry fails, continue only when that part is not required.
4. State "{agent-2}'s area was not collected" in the final report.
```

---

## Writing Principles

1. **State the shape and each phase's communication first** — Put the phase table at the top of the orchestrator.
2. **Give communication rules only to exchange phases** — Name who sends what to whom, and what happens when messaging is unavailable.
3. **Specify every `Agent` tool parameter** — `name`, `subagent_type`, `prompt`, `run_in_background`, and `model`.
4. **Make file paths absolute** — Do not use relative paths; clearly anchor paths under `_workspace/`.
5. **Declare dependencies between phases** — State which phase depends on which earlier result.
6. **Make error handling realistic** — Do not assume that everything succeeds.
7. **Test scenarios are required** — Include at least one normal scenario and one error scenario.

## Follow-up Keywords in the Description

Initial-run keywords alone are insufficient in an orchestrator description. It must include the following kinds of follow-up expressions:

- Rerun, run again, update, revise, and supplement
- "Repeat only part of {domain}"
- "Build on previous results" and "improve the result"
- Common requests for the domain, such as "launch," "promotion," and "trending" for a launch-strategy harness

Without follow-up keywords, the harness becomes effectively dead code after its first run.

## Selecting agent types

Set `subagent_type` when invoking `Agent`.

### Built-in types

| Type | Tool access | Suitable use |
|------|-------------|--------------|
| `general-purpose` | All tools, including WebSearch and WebFetch | Web research and general work |
| `Explore` | Read only; no Edit/Write | Codebase exploration and analysis |
| `Plan` | Read only; no Edit/Write | Architecture and planning |

### Custom types

Define an agent in `.claude/agents/{name}.md` and invoke it with
`subagent_type: "{name}"`. Custom agents have access to all tools.

### Selection criteria

| Situation | Recommendation | Reason |
|-----------|----------------|--------|
| Complex role reused across sessions | **Custom type** in `.claude/agents/` | Keep persona and operating principles in a file |
| Simple research or collection fully described by a prompt | **`general-purpose`** with a detailed prompt | No dedicated agent file needed for the instructions |
| Read-only analysis or review | **`Explore`** | Prevent accidental file edits |
| Design or planning only | **`Plan`** | Focus on analysis and prevent code changes |
| Implementation requiring file edits | **Custom type** | Full tools plus specialized instructions |

**Principle:** define every agent in `.claude/agents/{name}.md`. Even for built-in
types, create a definition describing the role, principles, and protocol. Files
support reuse in later sessions; an explicit communication protocol supports
collaboration quality.

**Model:** use the supported model selected by the `models` routing contract.
Record the selected model and reason in `Agent` calls; no model is mandatory
for every role. Preserve explicit user choices and current host restrictions.

## Agent definition structure

```markdown
---
name: agent-name
description: "One or two sentences describing the role. List trigger keywords."
---

# Agent Name — one-line role summary

You are a [role] specialist in [domain].

## Core responsibilities
1. Responsibility 1
2. Responsibility 2

## Operating principles
- Principle 1
- Principle 2

## Input/output protocol
- Input: [what arrives from where]
- Output: [what is written where]
- Format: [file format and structure]

## Communication protocol (exchange stages only)
- Receive: [message types and senders]
- Send: [message types and recipients]

## Error handling
- [Behavior on failure]
- [Behavior on timeout]

## Collaboration
- Relationships with other agents
```

## Skills versus agents

| Aspect | Skill | Agent |
|--------|-------|-------|
| Definition | Procedural knowledge and tool bundle | Expert persona and operating principles |
| Location | `.claude/skills/` | `.claude/agents/` |
| Activation | User-request keyword matching | Explicit invocation through Agent |
| Size | Small to large workflow | Small role definition |
| Purpose | How to do the work | Who does the work |

A skill is a **procedural guide** an agent consults while working.
An agent is an **expert role definition** that uses skills.

## Connecting skills and agents

| Method | Implementation | Suitable when |
|--------|----------------|---------------|
| **Skill tool invocation** | Tell the agent to invoke `/skill-name` with Skill | The skill is an independent, user-invocable workflow |
| **Inline prompt** | Include skill content directly in the agent definition | The skill is short, at most 50 lines, and dedicated to this agent |
| **Reference loading** | Read files under the skill's references/ only when needed | Content is large and conditionally needed |

Prefer the Skill tool for reusable workflows, inline content for dedicated short
instructions, and reference loading for large material.
