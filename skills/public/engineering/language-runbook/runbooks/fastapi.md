# FastAPI runbook

Framework layer, loaded with `runbooks/python.md` when `fastapi` is a dependency.

## Project commands

Use the commands `runbooks/python.md` finds. Add the FastAPI-specific ones the
project declares: the app entry point (`fastapi dev`, `uvicorn <module>:app`, or a
script in `pyproject.toml`) and any test settings for `TestClient` or an async
test client. Enable Ruff's `ASYNC` and `FAST` groups when the project does not
already select them, through `repository-setup`.

## Rules

### fastapi.async-blocking

- **Rule:** In an `async def` path operation or dependency, call only non-blocking I/O (an async HTTP client, an async database driver, `await asyncio.sleep`); when the library you need blocks, declare the function with plain `def`.
- **Why:** FastAPI runs plain `def` path operations in a threadpool but awaits `async def` ones directly, so a blocking call there holds every other request on that event loop.
- **Check:** lint: Ruff `ASYNC210` (`blocking-http-call-in-async-function`), `ASYNC230` (`blocking-open-call-in-async-function`) and `ASYNC251` (`blocking-sleep-in-async-function`).
- **Source:** https://fastapi.tiangolo.com/async/ · https://docs.astral.sh/ruff/rules/blocking-http-call-in-async-function/

### fastapi.annotated-depends

- **Rule:** Declare dependencies and parameters as `Annotated[T, Depends(...)]` or `Annotated[T, Query(...)]`, not as default values.
- **Why:** The default-value form is the pre-0.95 style that FastAPI no longer recommends, and it cannot be reused as one type alias such as `SessionDep`.
- **Check:** lint: Ruff `FAST002` (`fast-api-non-annotated-dependency`).
- **Source:** https://fastapi.tiangolo.com/tutorial/dependencies/ · https://docs.astral.sh/ruff/rules/fast-api-non-annotated-dependency/

### fastapi.session-per-request

- **Rule:** Provide the database session through a dependency that opens one session per request and yields it (`with Session(engine) as session: yield session`); never create a session at module level or share one across requests.
- **Why:** A shared session carries one request's uncommitted state into another and is used concurrently by requests that run at the same time.
- **Check:** search: `rg -n '^[A-Za-z_][A-Za-z0-9_]*\s*=\s*(Session|SessionLocal)\(' -g '*.py'` finds module-level sessions.
- **Source:** https://fastapi.tiangolo.com/tutorial/sql-databases/

### fastapi.pydantic-v2

- **Rule:** Write Pydantic v2 APIs: `model_dump()`, `model_validate()`, `@field_validator`, and `model_config = ConfigDict(from_attributes=True)`; not `.dict()`, `parse_obj()`, `@validator`, `class Config` or `orm_mode`.
- **Why:** The v1 names are deprecated in Pydantic 2 and emit deprecation warnings, and examples written for v1 still use them.
- **Check:** test: run the tests with `-W error::pydantic.warnings.PydanticDeprecatedSince20`; search: `rg -n '\.dict\(\)|parse_obj\(|@validator\b|orm_mode|class Config:' -g '*.py'`.
- **Source:** https://docs.pydantic.dev/latest/migration/

### fastapi.lifespan

- **Rule:** Put startup and shutdown work in a lifespan handler (the `lifespan=` argument of `FastAPI`), not in `@app.on_event("startup")` or `@app.on_event("shutdown")`.
- **Why:** The `on_event` decorators are deprecated, and a lifespan keeps setup and teardown of one resource in one place.
- **Check:** search: `rg -n 'on_event\(' -g '*.py'`.
- **Source:** https://fastapi.tiangolo.com/advanced/lifespan/

### fastapi.response-model

- **Rule:** Declare each endpoint's response type (return annotation or `response_model=`) as an output model without secret fields; never return the input or ORM model that holds a password or token.
- **Why:** FastAPI filters the output to the declared type, so returning the input model sends every field it holds.
- **Check:** test: a test that calls the endpoint and asserts the response JSON has no secret keys.
- **Source:** https://fastapi.tiangolo.com/tutorial/response-model/

## Links

- [Python test procedure (test-driven-development)](../../tdd/langs/python.md)
- [Lint rule setup (repository-setup)](../../setup/references/lint-setup.md)
