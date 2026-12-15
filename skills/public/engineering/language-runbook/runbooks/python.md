# Python runbook

Language layer for Python projects. Load `runbooks/fastapi.md` with it when
FastAPI is a dependency.

## Project commands

Read `pyproject.toml` first: `[tool.ruff]`, `[tool.mypy]` or `[tool.pyright]`,
`[tool.pytest.ini_options]`, and any task table (`[tool.poe.tasks]`,
`[tool.hatch.envs.*.scripts]`). Then look for the runner the project already
uses: `Makefile`, `noxfile.py`, `tox.ini`, `justfile`, or the CI workflow.

Run tools through the project's environment: `uv run` when `uv.lock` exists,
`poetry run` when `poetry.lock` exists. The usual set is `ruff check`,
`ruff format --check`, the configured type checker, and `pytest`. Run lint, type
check and tests before claiming done; a tool that is not installed is "not run",
not a pass.

## Rules

### python.aware-datetime

- **Rule:** Create timestamps with an explicit zone, `datetime.now(timezone.utc)`; never call `datetime.utcnow()` or a bare `datetime.now()`.
- **Why:** Both return naive values that compare and serialize as if they were local time, and `utcnow()` is deprecated since Python 3.12.
- **Check:** lint: Ruff `DTZ003` (`call-datetime-utcnow`) and `DTZ005` (`call-datetime-now-without-tzinfo`).
- **Source:** https://docs.python.org/3/library/datetime.html#datetime.datetime.utcnow · https://docs.astral.sh/ruff/rules/call-datetime-utcnow/

### python.keep-task-reference

- **Rule:** Keep a reference to every `asyncio.create_task(...)` result, in a variable you await, a set you discard from on completion, or an `asyncio.TaskGroup`.
- **Why:** The event loop keeps only weak references to tasks, so an unreferenced task can disappear mid-execution.
- **Check:** lint: Ruff `RUF006` (`asyncio-dangling-task`).
- **Source:** https://docs.python.org/3/library/asyncio-task.html#asyncio.create_task

### python.request-timeout

- **Rule:** Pass `timeout=` to every `requests` call.
- **Why:** Without a timeout, a call to an unresponsive server waits indefinitely and holds the worker.
- **Check:** lint: Ruff `S113` (`request-without-timeout`).
- **Source:** https://requests.readthedocs.io/en/latest/user/quickstart/#timeouts

### python.raise-from

- **Rule:** Inside an `except` block, raise the replacement exception with `from err`, or `from None` when hiding the cause is intended.
- **Why:** Without `from`, the traceback presents the original error as an accident during handling instead of the cause.
- **Check:** lint: Ruff `B904` (`raise-without-from-inside-except`).
- **Source:** https://docs.python.org/3/tutorial/errors.html#exception-chaining

### python.no-shell-true

- **Rule:** Pass `subprocess` commands as an argument list; do not use `shell=True` with a string built from any input.
- **Why:** With `shell=True` the shell parses the string, so input containing `;` or `$(...)` runs commands.
- **Check:** lint: Ruff `S602` (`subprocess-popen-with-shell-equals-true`).
- **Source:** https://docs.python.org/3/library/subprocess.html#security-considerations

### python.mutable-default

- **Rule:** Do not use a mutable object such as `[]`, `{}` or `set()` as a parameter default; default to `None` and create the object inside the function.
- **Why:** The default is evaluated once, when the function is defined, so every call shares and mutates the same object.
- **Check:** lint: Ruff `B006` (`mutable-parameter-default`).
- **Source:** https://docs.python.org/3/tutorial/controlflow.html#default-argument-values

### python.explicit-encoding

- **Rule:** Pass `encoding="utf-8"` (or the format's declared encoding) to `open()`, `Path.read_text()` and `Path.write_text()` in text mode.
- **Why:** The default is the locale encoding, so the same file decodes differently on Windows or under a C locale.
- **Check:** lint: Ruff `PLW1514` (`unspecified-encoding`, a preview rule that needs `--preview`); flag: `python -X warn_default_encoding` emits `EncodingWarning`.
- **Source:** https://peps.python.org/pep-0597/ · https://docs.astral.sh/ruff/rules/unspecified-encoding/

## Links

- [Python test procedure (test-driven-development)](../../tdd/langs/python.md)
- [Lint rule setup (repository-setup)](../../setup/references/lint-setup.md)
