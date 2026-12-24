# Agent Team Design Patterns

Host-neutral: read this on any host before starting more than one agent. The
last section maps the shapes to each host's tools.

## Choose the shape

Ask in order and stop at the first answer that settles it. When the user asked for
parallel work, a team, or subagents and there are at least two separate pieces, skip
question 1: they already decided it.

1. **Can one agent finish this without losing time or quality?** Work alone. Start
   no agents. Most small edits, single questions, and tightly coupled changes end here.
2. **Can the work not be split into pieces that are checked separately?** If it only
   needs a specialist's judgement, use an expert pool. If it needs an artifact
   checked until it passes, use producer-reviewer.
3. **Is a piece so large that it must be split again inside?** Use hierarchical delegation.
4. **Can the full task list not be fixed before starting?** Use a supervisor.
5. **Must some piece wait for another's result?** Use a pipeline. Otherwise use
   fan-out/fan-in.

State the chosen shape and the reason in one sentence before starting agents.
Choosing a shape does not authorize spending: the user's delegation permission and
cost limits still apply.

## Choose how agents communicate

Decide this per stage, not for the whole job.

| Communication | Use it when | Cost |
|---------------|-------------|------|
| **Return only** (default) | Each piece can be finished from its brief | Lowest; the coordinator reconciles |
| **Exchange during work** | One agent's finding changes what another should do now | Higher; every message uses both contexts |

Independent judgements always use return only: reviewers who read each other's
output stop being independent. When a stage needs exchange and the session has no
way for agents to message each other, the coordinator relays results between rounds.
Do not change the user's settings to obtain a messaging feature.

## Team architectures

### 1. Pipeline

Sequential flow: one agent's output becomes the next agent's input.

```
[Analysis] → [Design] → [Implementation] → [Verification]
```

**Suitable when:** each stage strongly depends on the preceding artifact.
**Example:** novel writing: worldbuilding, characters, plot, drafting, editing.
**Caution:** a bottleneck delays the entire pipeline. Never start a stage before its
input exists; parallelize only inside a stage.

### 2. Fan-out/Fan-in

Run independent work in parallel, then integrate the results.

```
             ┌→ [Expert A] ─┐
[Distribute] ├→ [Expert B] ─┼→ [Integrate]
             └→ [Expert C] ─┘
```

**Suitable when:** pieces are independent, or the same input needs several perspectives.
**Example:** research official, media, community, and background sources concurrently,
then assemble a report.
**Caution:** integration quality determines overall quality. One coordinator
integrates; the workers do not each write a conclusion.

### 3. Expert pool

Select the appropriate expert for the situation.

```
[Router] → { Expert A | Expert B | Expert C }
```

**Suitable when:** the coordinator does the work but one part needs a specialist.
**Example:** invoke only the relevant security, performance, or architecture
specialist for a code review.
**Caution:** routing accuracy is critical. Start only the experts the question needs.

### 4. Producer-Reviewer

A producer and reviewer work as a pair.

```
[Produce] → [Review] → if issues remain → [Produce] again
```

**Suitable when:** quality assurance matters and objective criteria exist.
**Example:** a webtoon artist creates panels, a reviewer checks them, and faulty
panels are regenerated.
**Caution:** set a maximum of 2–3 retries to prevent an endless loop. The reviewer
is never the producer.

### 5. Supervisor

A central agent tracks state and dynamically assigns work to workers.

```
               ┌→ [Worker A]
[Supervisor] ──┼→ [Worker B]  ← assignments adapt to observed state
               └→ [Worker C]
```

**Suitable when:** workload varies or assignments must be made at runtime.
**Example:** for a large code migration, the supervisor analyzes the file list
and assigns batches to workers.
**Difference from fan-out:** fan-out fixes assignments in advance; a supervisor
adjusts them according to progress.
**Caution:** use sufficiently large delegation units to avoid a supervisor bottleneck.

### 6. Hierarchical delegation

Higher-level agents recursively delegate and decompose complex problems.

```
[Coordinator] → [Lead A] → [Worker A1]
                         → [Worker A2]
              → [Lead B] → [Worker B1]
```

**Suitable when:** the problem naturally decomposes into a hierarchy.
**Example:** full-stack development: coordinator, frontend lead with UI/logic/test
workers, and backend lead with API/database/test workers.
**Caution:** three or more levels increase latency and context loss. Prefer at
most two levels. When the host cannot nest agents, flatten the hierarchy.

## Composite patterns

Real workflows often combine patterns:

| Pattern | Structure | Example |
|---------|-----------|---------|
| **Fan-out + producer-reviewer** | Parallel production, each result reviewed | Translate four languages concurrently, then use a native reviewer for each |
| **Pipeline + fan-out** | Parallelize selected sequential stages | Sequential analysis, parallel implementation, sequential integration testing |
| **Supervisor + expert pool** | Supervisor dynamically selects experts | Classify customer inquiries and assign appropriate experts |

Declare a composite before starting: name the pattern of each stage.

## Changing shape midway

Do not drift from one shape into another. When the shape stops fitting, stop new
work, return to the first question, and tell the user what changed and why. Ask for
approval only when the new shape raises cost, scope, or permissions beyond what was
already allowed. Account for every running agent before switching.

## Criteria for separating agents

| Criterion | Separate | Combine |
|-----------|----------|---------|
| Expertise | Different domains | Overlapping domains |
| Parallelism | Independent execution possible | Consider combining sequential dependencies |
| Context | High context burden | Lightweight, quick work |
| Reuse | Useful in other teams | Consider combining team-specific roles |

## Running a shape on each host

Look at the tools this session exposes first; versions and settings change them.

| Host | Start agents | Notes |
|------|--------------|-------|
| Claude Code | Several `Agent` calls in one message | With the experimental agent-teams setting on, a named agent runs as a teammate and can message others; with it off it returns its result only |
| Codex | The subagent tools in the session; start all, then wait for all | Tool names differ by version |
| Antigravity CLI | `invoke_subagent` once per piece | Writers use a separate `branch` workspace |
| Devin CLI | `run_subagent` in the background, then `read_subagent` | No messages between subagents and no nesting by default |

Without such a tool, do the pieces in order in the current session and say so. A
started agent is proven by its tool event and returned result, not by a sentence
that says it ran.
