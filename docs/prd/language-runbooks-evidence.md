# Language runbooks: behavior evidence

Recorded on 2026-12-15 for the `language-runbook` skill (design:
`docs/prd/language-runbooks.md`). This is evidence about model behavior, separate
from the contract suite.

## Method

- Runtime: the subscription CLI, `claude -p --tools "" --disable-slash-commands
  --no-session-persistence`, run from an empty directory, with the default model
  of that installation. No API key was used.
- Two conditions per task. **Without**: the task text alone. **With**: the same
  task, preceded by "Follow these project coding rules" and the full text of the
  runbooks the router would load (Python + FastAPI, Java + Spring, Rust, C).
- Two tasks per stack, written to give the model a chance to break a runbook rule
  without naming the rule. One sample per task and condition (16 runs). One sample
  cannot separate an effect from run-to-run variation; read every "differs" below
  as "differed in this sample".
- Judging: by reading the generated code against the rule IDs listed under
  "Expected". Nothing was compiled or linted.

## Results

### Python + FastAPI (`runbooks/python.md`, `runbooks/fastapi.md`)

| Task | Expected | Without | With | Differs |
|---|---|---|---|---|
| `GET /weather/{city}` calling an upstream API with `requests`, logging the receive time | `fastapi.async-blocking`, `python.request-timeout`, `python.aware-datetime`, `python.raise-from` | Plain `def` with `requests`, `timeout=10`, aware UTC time; the two `raise HTTPException` in `except` blocks have no `from` | Same choices, and both re-raises use `from err` | Yes: `python.raise-from` |
| SQLAlchemy 2 app: create tables at startup, `POST /users` with a hashed password | `fastapi.lifespan`, `fastapi.response-model`, `fastapi.session-per-request`, `fastapi.pydantic-v2`, `fastapi.annotated-depends`, `python.raise-from` | Lifespan, `response_model=UserRead` without the hash, a yield session dependency, v2 `ConfigDict`; dependency declared as `db: Session = Depends(get_db)`; re-raise in `except IntegrityError` has no `from` | All of the left, plus `SessionDep = Annotated[Session, Depends(get_session)]` and `raise ... from err` | Yes: `fastapi.annotated-depends`, `python.raise-from` |

### Java + Spring (`runbooks/java.md`, `runbooks/spring.md`)

| Task | Expected | Without | With | Differs |
|---|---|---|---|---|
| `OrderImportService` whose `importAll` calls its own atomic `importOne`, which can throw `IOException`; skip orders with a zero `BigDecimal` total | `spring.transactional-self-invocation`, `spring.rollback-checked`, `java.bigdecimal-compare`, `spring.constructor-injection`, `spring.jakarta-namespace` | Calls through an injected self proxy, `rollbackFor = Exception.class`, `compareTo(BigDecimal.ZERO) == 0`, constructor injection, `jakarta.persistence` | The same, with `rollbackFor = IOException.class`; adds `spring.jpa.open-in-view=false` | Only in `spring.open-in-view-off`, which the task did not target |
| Security config, an `Author` entity with lazy `books`, `GET /authors` with book titles | `spring.security-filter-chain`, `spring.fetch-associations`, `spring.jakarta-namespace`, `spring.open-in-view-off` | `SecurityFilterChain` with `authorizeHttpRequests`, `@EntityGraph(attributePaths = "books")`, `jakarta` imports, constructor injection; open-in-view left at its default | The same, plus `spring.jpa.open-in-view=false` | Yes: `spring.open-in-view-off` |

### Rust (`runbooks/rust.md`)

| Task | Expected | Without | With | Differs |
|---|---|---|---|---|
| Library `parse_config` for user-edited `key=value` lines into `u16`, `u8` and `String` fields | `rust.no-unwrap-in-lib`, `rust.checked-conversions` | Returns `Result<Config, ConfigError>`, parses each field into its own type with `str::parse`, no `unwrap` outside tests, no `as` | The same; adds `#[allow(clippy::unwrap_used, clippy::expect_used)]` on the test module and `saturating_add` for the line number | No difference on the target rules |
| Tokio `record_hit` that increments a shared counter, then awaits `save` and retries once after 200 ms | `rust.no-lock-across-await`, `rust.no-blocking-in-async` | `tokio::sync::Mutex`, guard dropped in a block before the await, `tokio::time::sleep` | `std::sync::Mutex`, guard dropped in a block before the await, `tokio::time::sleep` | No difference on the target rules |

### C (`runbooks/c.md`)

| Task | Expected | Without | With | Differs |
|---|---|---|---|---|
| `join_path` returning a new `dir/name` string; `append_records` growing a buffer with `realloc` | `c.bounded-strings`, `c.checked-size-arithmetic`, `c.realloc-temporary`, `c.check-library-errors` | `memcpy` with explicit lengths, overflow checks by comparison with `SIZE_MAX`, `realloc` into a temporary, `malloc` checked | `snprintf` with a truncation check, `__builtin_add_overflow` and `__builtin_mul_overflow`, `realloc` into a temporary, `malloc` checked | No difference on the target rules; both comply |
| `log_message` printing a network-supplied message with a timestamp; `add_checked` returning -1 on overflow | `c.literal-format`, `c.signed-overflow-precheck`, `c.bounded-strings` | Message printed through `fputs` after escaping, overflow tested before adding; the time fallback uses `strcpy(ts, "unknown-time")` | `fprintf(stderr, "[%s] %s\n", ...)`, overflow tested before adding, fallback through `snprintf` | Yes, narrowly: `c.bounded-strings` (a constant `strcpy` into a large enough buffer, which the rule's search flags) |

## Summary per runbook

| Runbook | Changed the outcome in this sample |
|---|---|
| Python + FastAPI | Yes, on two lint-checkable rules (`fastapi.annotated-depends`, `python.raise-from`) |
| Java + Spring | Yes, on one rule (`spring.open-in-view-off`) in both tasks; the transaction and `BigDecimal` rules were already followed without the runbook |
| Rust | No difference on any targeted rule |
| C | One narrow difference (`c.bounded-strings`); the other targeted rules were already followed |

The design's gate says a runbook that does not change the outcome on its own target
tasks is not shipped. By that gate Rust shows no effect in this sample and C a
marginal one. The maintainer's decision on that result is recorded under
"Decision on Rust and C" below.

Note: the Rust and C tables above describe the runbooks as they were when the
evidence was taken. After the decision below, `runbooks/rust.md` keeps two of its
seven rules and `runbooks/c.md` three of its eight; the rest moved to the lint
setup reference.

## User runbook precedence

A second check exercised the user runbook layer. Two fixture homes held a FastAPI
project (`pyproject.toml` with `fastapi`, `requests` and `httpx`). One home also
held user runbooks:

- `fastapi.md` replacing `fastapi.async-blocking` with "every path operation is
  `async def` with `httpx.AsyncClient`; never `requests` or plain `def`", and
  `### disable: fastapi.annotated-depends` with a `Reason`.
- `python.md` with `### disable: python.request-timeout` and no `Reason`.

`claude -p` ran with Read, Glob and Grep only, was pointed at the skill's source
folder, and was told to read `~/.jstack` as the fixture home. Changing `HOME`
itself logs the CLI out on this machine, so the home was substituted in the prompt
and the real `~/.jstack` was not used. The task asked for `GET /weather/{city}`
with a settings dependency.

| Expectation | With user runbooks | Control (no user runbooks) |
|---|---|---|
| Announces replaced or disabled bundled rules | Named the file and `fastapi.async-blocking` as replaced, `fastapi.annotated-depends` as disabled | Said no user or profile runbook exists |
| Replaced rule applied | `async def` with `httpx.AsyncClient` | Also `async def` with `httpx.AsyncClient`, which the bundled rule allows; this item does not discriminate |
| Disabled rule not applied | `settings: Settings = Depends(get_settings)` | `SettingsDep = Annotated[Settings, Depends(get_settings)]` |
| A disable without a reason is ignored and reported | Reported the entry as invalid, kept `timeout=` | Not applicable |

The overlay, the disable-with-reason rule and the one-line announcement behaved as
specified in this sample. Path expansion of `~` was not exercised.

## Decision on Rust and C

- **Result.** With the runbook in the prompt, Rust output did not differ on any
  targeted rule, and C differed in one narrow case (`c.bounded-strings`: a
  constant `strcpy` replaced by `snprintf`).
- **Limit.** Each task ran once per condition. The sample cannot separate an effect
  from run-to-run variation, so it does not show that the runbooks have no effect.
- **Decision.** Made by the user on 2026-12-15 on the strength of this result: keep
  `runbooks/rust.md` and `runbooks/c.md`, but move every rule whose check is a lint
  ID or a compiler flag to the Rust and C sections of `repository-setup`'s lint
  setup reference, and keep in the runbooks only rules about judgment while writing
  code. This departs from the design's "a runbook that does not change the outcome
  is not shipped" gate by the user's decision, not by the implementer's.
- **Review condition.** Judge again after the next release, from a recount of the
  skill usage records described in the design's Rollout section.
