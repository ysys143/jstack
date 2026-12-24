---
name: parallel-execution
description: "Split work across agents and verify results. Triggers: 병렬로, 팀으로, 나눠서 진행, 서브에이전트."
---

# Parallel work in Antigravity

1. Ask whether one agent can finish this without losing time or quality. If so, do the work yourself; this skill being selected is not a reason to start agents.
2. Otherwise read `payload/skills/team/references/agent-design-patterns.md` and choose the shape and each stage's communication with its questions. Say the shape in one sentence.
3. A request to work in parallel, as a team, or with subagents is the user's permission to start agents for that scope. Call `invoke_subagent` once per independent piece, before waiting for any of them. Give each a self-contained brief: the deliverable, the output shape, what is already established, what is out of scope, and how the result will be checked. A subagent does not see this conversation.
4. Record who owns each write scope. Agents that edit files use a separate `branch` workspace; read-only agents may inherit the current one.
5. Wait for every result, then combine them once in this session. Recheck returned artifacts against the assigned snapshot; an acknowledgment is not execution evidence. Retry a missing result once, then report it as a gap.

An explicitly selected workflow may define its own invocation through `run_workflow`. Use the shared routing procedure only with a verified candidate and actual transport. When this session exposes no delegation tool, or the tool cannot enforce the boundary, do the pieces in order in the current session and say so.
