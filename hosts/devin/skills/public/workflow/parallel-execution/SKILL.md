---
name: parallel-execution
description: "Read before you call run_subagent or split work. Triggers: 병렬로, 팀으로, 나눠서, 서브에이전트."
---

# Parallel work in Devin CLI

1. If the user asked for parallel work, a team, or subagents and there are at least two separate pieces, start agents. That request is also the permission for that scope. Do not overrule it because the pieces are small.
2. Otherwise ask whether one agent can finish this without losing time or quality. If so, do the work yourself; this skill being selected is not a reason to start agents.
3. Read `payload/skills/team/references/agent-design-patterns.md` and choose the shape and each stage's communication with its questions. Say the shape in one sentence.
4. Call `run_subagent` once per independent piece with `is_background: true`, before waiting for any of them. When one job repeats over many pieces, finish one piece first and then start the rest together. Use the `subagent_explore` profile for read-only work and `subagent_general` for changes. Give each a self-contained brief: the deliverable, the output shape, what is already established, what is out of scope, and how the result will be checked. A subagent does not see this conversation.
5. Record who owns each write scope. Background agents share this checkout, so run writers one at a time unless each has its own git worktree, and never give two agents the same file. Background agents have unapproved tools denied, so give a writer only work the session already allows.
6. Collect every result with `read_subagent`, then combine them once in this session. Check returned artifacts against the files; an acknowledgment is not execution evidence. Retry a missing result once, then report it as a gap.

A subagent cannot start its own subagents by default, so flatten a hierarchy to one level. Subagents do not message each other; relay findings between rounds. When `run_subagent` is missing because subagents are turned off, do the pieces in order in this session and say so.
