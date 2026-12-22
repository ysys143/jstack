# Behavior mutations from type rewrites

Retyping code to satisfy a strict checker can change what it does while every type check
passes. These eight classes were found by real-path tests after a large type campaign;
unit tests with mocks passed for most of them. Review each slice for every class before
calling it done. The signal says what to search the diff for.

| # | Mutation | Why it breaks | Signal in the diff |
| --- | --- | --- | --- |
| 1 | Attribute access rewritten through `vars(obj)["name"]` | Methods and properties are not in the instance dictionary, and objects with `__slots__` have none, so the lookup raises | `vars(` added where `obj.name` or `getattr` was |
| 2 | A factory call invented by casting an instance and calling it | Calling a class is harmless; calling an instance invokes `__call__` or fails | `cast(` on an instance followed by `()` |
| 3 | A `.get()` chain replaced by indexing | A missing key that was tolerated becomes a `KeyError` | fewer `.get(` calls in a file; `[...]` on decoded data |
| 4 | Keyword unpacking replaced by explicit arguments | Defaults and extra keys that `f(**row)` passed through are lost | `**` removed at a call site |
| 5 | A test double's signature narrowed | `**kwargs` forwarded unknown keywords; explicit parameters drop them or change defaults | test stubs gain named parameters |
| 6 | A lambda closure extracted to a module function | The function no longer captures the variable the lambda closed over | `lambda` removed next to a new top-level helper |
| 7 | A mock's `spec` removed | `isinstance` checks against the spec class stop matching, so a branch is skipped | `MagicMock(spec=` becomes `MagicMock()` |
| 8 | One mock split into two | Setup lands on one object while the code under test receives the other | two mock variables where one was configured and injected |

Common roots: a narrowing helper that accepts the value but loses its runtime shape, and a
default removed from `getattr(obj, name, default)` because the checker preferred a plain
attribute. When a regression appears, compare against the baseline revision rather than
the previous slice, since several slices may have touched the same path.
