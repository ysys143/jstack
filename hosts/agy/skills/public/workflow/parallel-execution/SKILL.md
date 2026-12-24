---
name: parallel-execution
description: "You must read this before you call invoke_subagent. Triggers: 병렬로, 팀으로, 나눠서, 서브에이전트."
---

# Parallel work in Antigravity

1. If the user asked for parallel work, a team, or subagents and there are at least two separate pieces, start agents. That request is also the permission for that scope. Do not overrule it because the pieces are small.
2. Otherwise ask whether one agent can finish this without losing time or quality. If so, do the work yourself; this skill being selected is not a reason to start agents.
3. Read `payload/skills/team/references/agent-design-patterns.md` and choose the shape and each stage's communication with its questions. Say the shape in one sentence.
4. Call `invoke_subagent` once per independent piece, before waiting for any of them. When one job repeats over many pieces, finish one piece first and then start the rest together. Give each a self-contained brief: the deliverable, the output shape, what is already established, what is out of scope, and how the result will be checked. A subagent does not see this conversation.
5. Record who owns each write scope. Agents that edit files use a separate `branch` workspace; read-only agents may inherit the current one.
6. Wait for every result, then combine them once in this session. Recheck returned artifacts against the assigned snapshot; an acknowledgment is not execution evidence. Retry a missing result once, then report it as a gap.

An explicitly selected workflow may define its own invocation through `run_workflow`. Use the shared routing procedure only with a verified candidate and actual transport. When this session exposes no delegation tool, or the tool cannot enforce the boundary, do the pieces in order in the current session and say so.
