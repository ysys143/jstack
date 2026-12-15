# Routing cases for language-runbook

Each folder is one routing case for the `language-runbook` router. `tree/` is a
project snapshot and `expected.json` names the edited file (a path under `tree/`) and the expected
outcome: `load` with the set of runbooks, `ask`, or `stop`.

The skill's contract suite reads the router table in the skill's `SKILL.md`,
computes the outcome for every case without calling a model, and fails when it
differs from `expected.json` or when a table row is not exercised by any case.
These folders have no `case.yaml`, so model-graded evaluation does not pick them up.
