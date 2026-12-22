# Boundary contracts

Inside a strictly typed codebase, the weak points are the places where data arrives: an
HTTP body, a message, a file, a database row, or a value from another language. The
checker trusts whatever type is written there.

## Validate where data enters

- Decode into an unknown or untyped value, validate it with a schema, and only then give it
  the domain type. In Python use the model library's validation (for example a pydantic
  model or `TypeAdapter`); in TypeScript a runtime schema such as Zod with `safeParse`.
- A failed validation is a reported result, not a silent default. Log or surface which
  field failed, and decide per boundary whether the caller sees an error or a fallback.
- Never assert a type on a value that has not been validated (`as Foo` on `JSON.parse`, a
  `cast()` on a decoded body). The typed ESLint asset rejects this pattern for the body
  readers the project names.

## One origin for shapes shared across languages

When a backend and a frontend exchange the same shapes, write each shape once and generate
the rest.

1. Pick the origin: usually the side that validates first (for example the Python models
   that parse requests).
2. Generate the other side's schemas and types from it with a script kept in the
   repository.
3. Add a check mode to the generator that fails when the committed output differs from a
   fresh generation, and run it in CI and as a declared check in `.jstack/project.json`.
4. Add a parity test that sends real examples through both sides and compares the results,
   so a generator bug cannot pass silently.

## Decisions to record

Changing a lenient boundary to a validating one changes behavior: inputs that were accepted
are now rejected. List the affected routes or messages, how many formerly accepted inputs
now fail, and get the decision approved before merging.
