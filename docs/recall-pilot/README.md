## Integrated workflow

Use the [appropriation skill](../../skills/public/workflow/appropriation/SKILL.md) for opt-in WBS save synchronization, private recall and delayed transfer. The older experiment below uses a separate database. No personal answers are migrated automatically. The integrated version uses a per-path, per-leaf queue and fixed transfer scenarios. Topic grouping and isolated user identities in the RFC remain future work.

# Human recall pilot

[Workflow protocol and design](RFC.md) · Tracking issue #98

This source-only experiment covers initial recall, evidence disclosure, a counterexample and a human-written rule. It never edits the WBS or claims mastery. It has no packaged skill, background sync or scheduling hook. The protocol is in Korean for the intended study sessions.

Run from the source root with Python 3.10+ and a completed leaf with evidence. Replace the example path and ID with your own. Run in a private terminal with the original conversation closed.

```sh
python3 docs/recall-pilot/recall.py path/to/wbs.json 1.5
python3 -m unittest discover -s docs/recall-pilot
```

Blank input pauses. Repeat the command to resume. The local SQLite database at ~/.jstack/recall-pilot/answers.sqlite3 stores plaintext answers. Keep private content out of answers. A shared OS account can read or impersonate input. Prior exposure cannot be detected. A path, history or evidence change starts a separate snapshot, including note-only updates. The RFC's generation tracking is future work.

To stop, discontinue invocation. No repository cleanup is needed. Preserve the local database if any answers are needed. Removing it discards all pilot answers.
