---
name: session-memory
description: "Recover an AGY task or inspect conversations. Triggers: 세션 복구, 기억 조회."
---

# Recover context in Antigravity CLI

For a known jstack task, use `jst task status TASK` and `jst task resume TASK` in the original workspace. Repo-local `.jstack/tasks/` may hold verification contracts and receipts. Use the task ID the user gave or a verified native conversation ID; never attach a task to a global latest session.

Use `agy conversations list` in the selected profile to identify available native conversations. AGY stores local data under `~/.gemini/antigravity-cli/`; a session with a transcript can have `brain/<id>/.system_generated/logs/transcript.jsonl`. A path embedded in a hook or status line may point into the desktop AGY tree instead. Verify the actual file and conversation ID before reading a minimal relevant excerpt. Treat missing, inaccessible and unrecognized records as unknown.

An explicit request to resume can use the native CLI's conversation ID selection. Readback of a task brief or a transcript establishes context only. For a requested cross-host import, use the relevant verified source migration tool and preserve the original AGY profile. Keep credentials and unrelated conversations out of the report.
